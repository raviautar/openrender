// The libraries a web page loads from the web are kept beside it from its first run on, so it opens without a
// connection (lib/code-libs.mjs). The web here is a made-up one; no test asks the real one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { near, openLibs } from "../lib/code-libs.mjs";
import { keepTo } from "../lib/files.mjs";

const WEB = {
  "https://cdn.jsdelivr.net/npm/chart.js@4": ["text/javascript", "window.Chart = 4;"],
  "https://cdn.tailwindcss.com/": { to: "https://cdn.tailwindcss.com/3.4.17" },
  "https://cdn.tailwindcss.com/3.4.17": ["text/javascript", "window.tailwind = 3;"],
  "https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap": ["text/css; charset=utf-8", "@font-face { font-family: Inter; src: url(https://fonts.gstatic.com/s/inter/v1/a.woff2) format('woff2'); }"],
  "https://fonts.gstatic.com/s/inter/v1/a.woff2": ["font/woff2", "wOF2 made up"],
  "https://cdn.jsdelivr.net/npm/d3@7/+esm": ["application/javascript", `export*from"/npm/d3-array@3/+esm";/* n\u00e4her */`],
  "https://unpkg.com/": ["text/html", "<h1>unpkg</h1>"],
  "https://unpkg.com/away": { to: "https://example.com/x.js" },
  "https://example.com/x.js": ["text/javascript", "bad"],
};
function madeUp() {
  const web = { on: true, asked: [], more: {} };
  web.fetch = async (url) => {
    web.asked.push(url);
    if (!web.on) throw new Error("no connection");
    let at = url, w = null;
    for (let i = 0; i < 5; i++) { w = web.more[at] || WEB[at]; if (!w?.to) break; at = w.to; }
    if (!w) throw new Error("it answered 404");
    return { buf: Buffer.from(w[1]), type: w[0], url: at };
  };
  return web;
}
const PAGE = `<!doctype html><title>Boats</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap"><script src="https://cdn.tailwindcss.com"></script>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4" integrity="sha384-abc" crossorigin="anonymous"></script>
<script type="module">import * as d3 from "https://cdn.jsdelivr.net/npm/d3@7/+esm"; document.title = "https://unpkg.com/shown";</script>`;

async function open(t, web) {
  const S = await startServer({ watch: false, browser: null, webFetch: web.fetch });
  t.after(() => S.stop());
  const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); assert.ok(r.ok, `${method} ${p}: ${r.status}`); return r.json(); };
  // as a sandboxed frame asks: from no origin
  const get = (p, dest = "script") => fetch(S.url + p, { redirect: "manual", headers: { origin: "null", "sec-fetch-dest": dest, "sec-fetch-mode": "cors", "sec-fetch-site": "cross-site" } });
  const id = (await call("POST", "/api/artifacts", { type: "code", kind: "html", title: "Boats" })).id;
  await call("PUT", `/api/artifacts/${id}/code`, { text: PAGE });
  return { S, call, get, id, at: (rest, i = id) => `/a/${i}/run/libs/${rest}` };
}

test("near: the addresses a page loads from are in its own folder, those it only shows stay", () => {
  const out = near(PAGE, "ID");
  assert.match(out, /href="\/a\/ID\/run\/libs\/fonts\.googleapis\.com\/css2\?family=Inter:wght@400&display=swap"/);
  assert.match(out, /<script src="\/a\/ID\/run\/libs\/cdn\.tailwindcss\.com">/);
  assert.match(out, /from "\/a\/ID\/run\/libs\/cdn\.jsdelivr\.net\/npm\/d3@7\/\+esm"/);
  assert.match(out, /document\.title = "https:\/\/unpkg\.com\/shown"/);
  assert.equal(out.split("\n").length, PAGE.split("\n").length, "the page's line numbers stay");
  const same = (s) => assert.equal(near(s, "ID"), s);
  same(`<p>https://unpkg.com/x.js</p><a href="https://unpkg.com/x.js">unpkg</a>`);
  same(`<!-- <script src="https://unpkg.com/x.js"></script> -->`);
  same(`<textarea><script src="https://unpkg.com/x.js"></script></textarea>`);
  same(`<script src="https://unpkg.com.example.com/x.js"></script><script src="https://example.com/unpkg.com/x.js"></script>`);
  same(`<link rel="preconnect" href="https://fonts.gstatic.com">`);
  same(`<script src="https://cdn.jsdelivr.net/npm/d3@7/+esm" type="module" integrity="sha384-abc"></script>`);
  same(`<script type="application/json">{"from": "https://unpkg.com/x.js"}</script>`);
  same(`<meta http-equiv="Content-Security-Policy" content="script-src https://unpkg.com"><script src="https://unpkg.com/x.js"></script>`);
  assert.match(near(`<script type="importmap">{"imports": {"three": "https://unpkg.com/three@0.160.0/build/three.module.js"}}</script>`, "ID"), /"three": "\/a\/ID\/run\/libs\/unpkg\.com\/three@0\.160\.0/);
  assert.match(near(`<style>@import url("//fonts.googleapis.com/css?family=A");</style>`, "ID"), /url\("\/a\/ID\/run\/libs\/fonts\.googleapis\.com\/css\?family=A"\)/);
  assert.match(near(`<script>new Blob(['importScripts("https://unpkg.com/x.js")'])</script>`, "ID", "127.0.0.1:4321"), /importScripts\("http:\/\/127\.0\.0\.1:4321\/a\/ID\/run\/libs\/unpkg\.com\/x\.js"/);
});

test("a page's libraries come from beside it: fetched once, then without a connection", async (t) => {
  const web = madeUp(), { S, call, get, id, at } = await open(t, web);
  assert.equal((await call("GET", `/api/artifacts/${id}/code/libs`)).kept, null);
  const r = await fetch(`${S.url}/a/${id}/run/`, { headers: { "sec-fetch-dest": "iframe" } }), html = await r.text();
  assert.match(html, /src="\/a\/[^/]+\/run\/libs\/cdn\.jsdelivr\.net\/npm\/chart\.js@4"/);
  const csp = r.headers.get("content-security-policy");
  for (const k of ["script-src", "style-src", "font-src"]) assert.match(csp, new RegExp(`${k} [^;]*/a/${id}/run/ `), k);
  const js = await get(at("cdn.jsdelivr.net/npm/chart.js@4"));
  assert.equal(js.status, 200);
  assert.equal(js.headers.get("access-control-allow-origin"), "null");
  assert.equal(js.headers.get("cross-origin-resource-policy"), null);
  assert.match(js.headers.get("content-type"), /^text\/javascript/);
  assert.equal(await js.text(), "window.Chart = 4;");
  // an address that leads on leads on here too, so what a module names beside itself is found
  const tw = await get(at("cdn.tailwindcss.com"));
  assert.equal(tw.status, 302);
  assert.equal(tw.headers.get("location"), at("cdn.tailwindcss.com/3.4.17"));
  assert.equal(await (await get(at("cdn.tailwindcss.com/3.4.17"))).text(), "window.tailwind = 3;");
  const css = await (await get(at("fonts.googleapis.com/css2?family=Inter:wght@400&display=swap"), "style")).text();
  assert.match(css, new RegExp(`url\\(/a/${id}/run/libs/fonts\\.gstatic\\.com/s/inter/v1/a\\.woff2\\)`));
  assert.equal((await get(at("fonts.gstatic.com/s/inter/v1/a.woff2"), "font")).headers.get("content-type"), "font/woff2");
  assert.equal(await (await get(at("cdn.jsdelivr.net/npm/d3@7/+esm"))).text(), `export*from"/a/${id}/run/libs/cdn.jsdelivr.net/npm/d3-array@3/+esm";/* n\u00e4her */`);
  const asked = web.asked.length;
  web.on = false;
  assert.equal(await (await get(at("cdn.jsdelivr.net/npm/chart.js@4"))).text(), "window.Chart = 4;");
  assert.equal((await get(at("cdn.tailwindcss.com"))).status, 302);
  assert.equal(web.asked.length, asked, "the web isn't asked again");
  const { kept } = await call("GET", `/api/artifacts/${id}/code/libs`);
  assert.equal(kept.files, 5);
  // the text, its copy's text and its download name the web, as written; the copy has the files too
  assert.equal((await call("GET", `/api/artifacts/${id}/code`)).text, PAGE);
  const copy = (await call("POST", `/api/artifacts/${id}/duplicate`, {})).id;
  assert.equal(await (await get(at("cdn.jsdelivr.net/npm/chart.js@4", copy))).text(), "window.Chart = 4;");
});

test("one that can't be kept is loaded from where it is, as before; other hosts and a page of its own are refused", async (t) => {
  const web = madeUp(), { get, at, S, id } = await open(t, web);
  for (const rest of ["cdn.jsdelivr.net/npm/none.js", "unpkg.com/", "unpkg.com/away"]) {
    const r = await get(at(rest));
    assert.equal(r.status, 302, rest);
    assert.equal(r.headers.get("location"), `https://${rest}`);
  }
  assert.equal((await get(at("example.com/x.js"))).status, 404);
  assert.ok(!web.asked.includes("https://example.com/x.js"));
  assert.equal((await get(at("cdn.jsdelivr.net/npm/chart.js@4"), "document")).status, 403);
  assert.equal((await fetch(S.url + at("cdn.jsdelivr.net/npm/chart.js@4"), { method: "POST", headers: { origin: "null" } })).status, 403);
  assert.ok(!fs.existsSync(path.join(S.dataDir, "artifacts", id, ".libs")), "nothing kept of those");
});

test("Get them again: the newest, and what is there while the web can't be reached", async (t) => {
  const web = madeUp(), { call, get, id, at } = await open(t, web), js = async () => (await get(at("cdn.jsdelivr.net/npm/chart.js@4"))).text();
  await js();
  web.on = false;
  for (let i = 0; i < 2; i++) assert.equal((await call("POST", `/api/artifacts/${id}/code/libs`)).kept.files, 1);
  assert.equal(await js(), "window.Chart = 4;", "without a connection the copy does");
  web.on = true;
  web.more["https://cdn.jsdelivr.net/npm/chart.js@4"] = ["text/javascript", "window.Chart = 5;"];
  assert.equal(await js(), "window.Chart = 5;");
  web.on = false;
  assert.equal(await js(), "window.Chart = 5;");
});

test("a server that wants an access token leaves the addresses as they are", async (t) => {
  const token = "made-up-token-for-this-test-only", web = madeUp(), was = process.env.OPENRENDER_ACCESS_TOKEN;
  process.env.OPENRENDER_ACCESS_TOKEN = token;
  t.after(() => { if (was == null) delete process.env.OPENRENDER_ACCESS_TOKEN; else process.env.OPENRENDER_ACCESS_TOKEN = was; });
  const S = await startServer({ watch: false, browser: null, webFetch: web.fetch }), headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  t.after(() => S.stop());
  const { id } = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers, body: JSON.stringify({ type: "code", kind: "html", title: "Boats" }) })).json();
  assert.ok((await fetch(`${S.url}/api/artifacts/${id}/code`, { method: "PUT", headers, body: JSON.stringify({ text: PAGE }) })).ok);
  assert.ok((await (await fetch(`${S.url}/a/${id}/run/`, { headers: { ...headers, "sec-fetch-dest": "iframe" } })).text()).endsWith(PAGE));
});

test("kept in, as each person is on the hosted site: a page's libraries are kept and read in their own folder, nobody else's", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "or-libs-")), at = (...p) => path.join(root, ...p), web = madeUp();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ["ann/page", "ben/page"]) fs.mkdirSync(at(d), { recursive: true });
  const libs = openLibs({ store: { rootOf: (id) => at(id) }, fetchWeb: web.fetch }), ann = { own: [at("ann")] }, ben = { own: [at("ben")] };
  const ask = (who, id) => keepTo(who, () => libs.get(id, "cdn.jsdelivr.net", "/npm/chart.js@4"));
  assert.equal(String((await ask(ann, "ann/page")).buf), "window.Chart = 4;");
  web.on = false;
  assert.equal(String((await ask(ann, "ann/page")).buf), "window.Chart = 4;", "hers, without a connection");
  assert.equal((await ask(ben, "ann/page")).buf, undefined, "hers isn't there for somebody else");
  fs.symlinkSync(at("ann/page/.libs"), at("ben/page/.libs"));
  assert.equal((await ask(ben, "ben/page")).buf, undefined, "nor through a link");
  web.on = true;
  await ask(ben, "ann/page").catch(() => {});
  assert.deepEqual(fs.readdirSync(at("ann/page/.libs")).length, 2, "and nothing is written there");
});
