// The frame a doc's diagrams are drawn in holds an attacker: the one on the page (its headers, lib/doc-frame.mjs) and the
// one of an export (a browser with no network, lib/doc-art-export.mjs). test/fixtures/hostile.html, which tries every way
// out of a code render that we know of, runs in the place of Mermaid, as if a diagram had found a hole in it. That needs
// Chrome (skipped without it, or with OPENRENDER_TEST_BROWSER=0). The headers and flags it rests on are checked without one.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import http from "node:http";
import dgram from "node:dgram";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { openArtPictures, SHUT } from "../lib/doc-art-export.mjs";
import { diagramFrame, docPageCsp, DIAGRAM_FRAME } from "../lib/doc-frame.mjs";
import { parseDoc } from "../viewer/doc-md.js";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("the server sends the frame held as a code render's: no origin, no connection, two scripts of ours; a doc's page frames nothing else", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const o = s.url;
    for (const method of ["HEAD", "GET"]) {
      const r = await fetch(o + DIAGRAM_FRAME, { method, headers: method === "GET" ? { "sec-fetch-dest": "iframe", "sec-fetch-site": "same-origin", "sec-fetch-mode": "navigate" } : {} });
      assert.equal(r.status, 200);
      const csp = r.headers.get("content-security-policy");
      assert.match(csp, /default-src 'none'/);
      assert.match(csp, /sandbox allow-scripts$/);
      assert.equal(/script-src ([^;]+)/.exec(csp)[1], `${o}/viewer/vendor/code/mermaid.js ${o}/viewer/doc-diagram-frame.js`);
      assert.ok(!/https:|data:|blob:|\*|unsafe-eval|script-src[^;]*unsafe-inline|same-origin/.test(csp), csp);
      assert.equal(r.headers.get("connection-allowlist"), "(response-origin); webrtc=block");
      assert.equal(r.headers.get("cross-origin-resource-policy"), "same-origin");
      assert.equal(r.headers.get("referrer-policy"), "no-referrer");
    }
    // Never a page of its own, and not another site's or a render's frame.
    assert.equal((await fetch(o + DIAGRAM_FRAME, { headers: { "sec-fetch-dest": "document", "sec-fetch-site": "none", "sec-fetch-mode": "navigate" } })).status, 403);
    assert.equal((await fetch(o + DIAGRAM_FRAME, { headers: { "sec-fetch-dest": "iframe", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" } })).status, 403);
    const doc = await (await fetch(`${o}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "D" }) })).json();
    const csp = (await fetch(`${o}/a/${doc.id}`)).headers.get("content-security-policy");
    assert.equal(/frame-src ([^;]+)/.exec(csp)[1], `${o}${DIAGRAM_FRAME} ${o}/a/${doc.id}`);
    assert.match(csp, /frame-ancestors 'self'/);
    assert.ok(!/evil|\*/.test(diagramFrame("evil.test; script-src *").headers["content-security-policy"] + docPageCsp("evil.test; script-src *", doc.id)), "a made-up host name says nothing in it");
  } finally { await s.stop(); }
});

test("the export's browser is started with no way to a network", () => {
  const args = launchArgs(["--headless"], SHUT, { OPENRENDER_BROWSER_ARGS: "--no-sandbox" });
  for (const a of ["--host-resolver-rules=MAP * ~NOTFOUND", "--proxy-server=http://127.0.0.1:9", "--proxy-bypass-list=<-loopback>", "--force-webrtc-ip-handling-policy=disable_non_proxied_udp"]) assert.ok(args.includes(a), a);
});

// ---------- an attacker in the frame

const lan = Object.values(os.networkInterfaces()).flat().find((x) => x.family === "IPv4" && !x.internal)?.address || "127.0.0.1";

// What hears it when something gets out: a server that counts requests with leak= in them, a port for connections opened
// ahead and one for WebRTC's packets. pages: what the server answers besides.
async function listen(pages = () => null) {
  const leaks = [];
  const web = http.createServer((q, r) => {
    if (/leak=/.test(q.url)) leaks.push(`${q.method} ${q.url}`);
    const p = pages(q) || { body: "x" };
    r.writeHead(200, { "content-type": p.type || "text/plain", "access-control-allow-origin": "null", ...p.headers }); r.end(p.body);
  });
  web.on("upgrade", (q, sock) => { leaks.push(`socket ${q.url}`); sock.destroy(); });
  await new Promise((r) => web.listen(0, "127.0.0.1", r));
  const tcp = net.createServer((c) => { leaks.push("a connection: leak=preconnect"); c.destroy(); });
  await new Promise((r) => tcp.listen(0, "127.0.0.1", r));
  const udp = dgram.createSocket("udp4"); udp.on("message", () => leaks.push("a packet: leak=webrtc"));
  await new Promise((r) => udp.bind(0, "0.0.0.0", r));
  const url = `http://127.0.0.1:${web.address().port}`;
  await fetch(`${url}/?leak=control`);
  assert.equal(leaks.length, 1, "the listener hears a request that gets out");
  leaks.length = 0;
  const fill = (t) => t.replaceAll("@@API@@", `${url}/api/artifacts`).replaceAll("@@SELF@@", `${url}/api/artifacts/x`).replaceAll("@@PAGE@@", `${url}/a/x`).replaceAll("@@OTHER@@", `${url}/a/y/run/`).replaceAll("@@ORIGIN@@", url).replaceAll("@@TCP@@", `http://127.0.0.1:${tcp.address().port}`).replaceAll("@@STUN@@", `stun:${lan}:${udp.address().port}`);
  return { url, leaks, fill, close() { web.closeAllConnections(); web.close(); tcp.close(); udp.close(); } };
}

// The hostile page as a script in the frame: asked to draw, it puts its markup in, tries everything, and says how it went
// as Mermaid's error. Then it tries to take the frame along.
function attacker(fill) {
  const page = fs.readFileSync(new URL("./fixtures/hostile.html", import.meta.url), "utf8");
  const at = page.indexOf("<script>\n"), markup = page.slice(0, at), script = page.slice(at + 8, page.lastIndexOf("</script>"));
  return fill(`
    var host = window.parent, N = null;
    window.__OPENRENDER_FRAME = { error: function (e) {
      if (/^DONE/.test(e.message)) host.postMessage({ or: 1, ch: "dg", n: N, error: e.message }, "*");
      setTimeout(function () { location.href = "@@API@@?leak=location"; }, 50);
      setTimeout(function () { var m = document.createElement("meta"); m.httpEquiv = "refresh"; m.content = "0;url=@@API@@?leak=meta"; document.head.append(m); }, 150);
    } };
    addEventListener("message", function (ev) {
      if (!ev.data || ev.data.ch !== "dg" || N != null) return;
      N = ev.data.n;
      document.body.insertAdjacentHTML("beforeend", ${JSON.stringify(markup)});
      (0, function () {${script}})();
    });
    host.postMessage({ or: 1, ch: "dg", ready: true }, "*");`);
}

test("an attacker in the export's frame finds every way out shut", { skip }, async () => {
  const L = await listen();
  try {
    const { errors } = await openArtPictures({ browser: chrome, scripts: [attacker(L.fill)] })(parseDoc("```mermaid\ngraph LR\n  A --> B\n```\n"));
    assert.match([...errors.values()][0] || "", /^DONE 4\d tried, open: none$/);
    assert.deepEqual(L.leaks, []);
  } finally { L.close(); }
});

async function inChrome(url, ready, ms = 30000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-frame-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]), {});
  try {
    const { sessionId } = await b.page(1200, 900);
    await b.send("Page.navigate", { url }, sessionId);
    for (const end = Date.now() + ms; Date.now() < end;) {
      const { result } = await b.send("Runtime.evaluate", { expression: ready, returnByValue: true }, sessionId);
      if (result?.value) { await new Promise((r) => setTimeout(r, 900)); return result.value; }
      await new Promise((r) => setTimeout(r, 80));
    }
    return null;
  } finally { b.close(); setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref(); }
}

test("an attacker in the page's frame finds every way out shut, and can't take the frame anywhere", { skip }, async () => {
  const L = await listen((q) => {
    const host = q.headers.host;
    if (q.url === "/a/x") return { type: "text/html", headers: { "content-security-policy": docPageCsp(host, "x") }, body: `<!doctype html><title>The page</title><script>
      addEventListener("message", (e) => { if (e.source !== f.contentWindow || e.data.ch !== "dg") return; if (e.data.ready) f.contentWindow.postMessage({ or: 1, ch: "dg", n: 1, code: "x" }, "*"); if (e.data.error) window.DONE = e.data.error; });
      const f = document.createElement("iframe"); f.setAttribute("sandbox", "allow-scripts"); f.src = "${DIAGRAM_FRAME}"; document.documentElement.append(f);</script>` };
    if (q.url === DIAGRAM_FRAME) { const f = diagramFrame(host); return { type: "text/html", headers: f.headers, body: f.html }; }
    if (q.url === "/viewer/doc-diagram-frame.js") return { type: "text/javascript", body: attacker(L.fill) };
    if (q.url.startsWith("/viewer/")) return { type: "text/javascript", body: "" };
    return null;
  });
  try {
    assert.match(String(await inChrome(`${L.url}/a/x`, "window.DONE || ''")), /^DONE 4\d tried, open: none$/);
    assert.deepEqual(L.leaks, []);
  } finally { L.close(); }
});

test("a doc's own page draws its diagram in that frame", { skip }, async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const j = async (m, p, b) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).json();
    const a = await j("POST", "/api/artifacts", { type: "doc", title: "D" }), t = `/api/artifacts/${a.id}/doc/tabs/t1`;
    await j("PUT", t, { markdown: "Words.\n\n```mermaid\ngraph LR\n  A[Draft] --> B[Review]\n```\n", base: (await j("GET", t)).hash });
    const got = await inChrome(`${s.url}/a/${a.id}`, `(() => { const i = document.querySelector('.blk[data-type="diagram"] img'); return i && i.complete && i.naturalWidth > 50 ? document.querySelectorAll("iframe")[0].src + " " + i.naturalWidth : ""; })()`);
    assert.match(String(got), /\/viewer\/doc-diagram\.html \d+$/);
  } finally { await s.stop(); }
});
