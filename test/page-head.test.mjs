// The page of a render as it is sent: its title, first words, picture and tab icon are in it before any script runs, as
// text and never as markup, and nothing of it reaches somebody who may not open it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { describe, pageHead } from "../lib/page-head.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });
const call = async (method, p, body, to = S) => { const r = await fetch(to.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || String(r.status)); return j; };
const page = async (id, to = S, headers = {}) => (await fetch(`${to.url}/a/${id}`, { headers, redirect: "manual" })).text();
// fetch doesn't let a test say Origin or Host: the plain request does
const raw = (url, headers) => new Promise((done, no) => { const u = new URL(url); http.get({ host: u.hostname, port: u.port, path: u.pathname, headers }, (r) => { let t = ""; r.on("data", (d) => (t += d)); r.on("end", () => done({ status: r.statusCode, text: t, headers: r.headers })); }).on("error", no); });
const content = (html, name) => new RegExp(`<meta (?:property|name)="${name}" content="([^"]*)">`).exec(html)?.[1] ?? null;

test("title, words and tab icon of every kind, as they are now", async () => {
  const a = await call("POST", "/api/artifacts", { type: "doc", title: "Plan for March" });
  await call("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: "# Plan for March\n\nThe lighthouse opens at nine.\n\nBring a torch" });
  let html = await page(a.id);
  assert.match(html, /<title>Plan for March · OpenRender<\/title>/);
  assert.equal(content(html, "og:title"), "Plan for March");
  assert.equal(content(html, "description"), "The lighthouse opens at nine. Bring a torch");
  assert.equal(content(html, "og:url"), `${S.url}/a/${a.id}`);
  assert.equal(content(html, "og:image"), null, "no browser here to take one with");
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,[^"]+" type="image\/svg\+xml">/);
  await call("PATCH", `/api/artifacts/${a.id}`, { title: "Plan for April" });
  assert.match(await page(a.id), /<title>Plan for April · OpenRender<\/title>/);
  for (const type of ["design", "slides", "whiteboard", "sheet", "data", "design-system", "html"]) {
    const b = await call("POST", "/api/artifacts", { type, title: `One ${type}` });
    html = await page(b.id);
    assert.match(html, new RegExp(`<title>One ${type} · OpenRender</title>`));
    assert.ok(content(html, "og:description"), type);
    assert.equal((html.match(/<title>/g) || []).length, 1);
  }
  assert.match(await page("nothing-here"), /<title>OpenRender<\/title>/);
});

test("the same page twice is a 304; a change is a new one", async () => {
  const a = await call("POST", "/api/artifacts", { type: "design", title: "Screens" });
  const r = await fetch(`${S.url}/a/${a.id}`), tag = r.headers.get("etag");
  assert.equal(r.headers.get("content-security-policy"), "frame-ancestors 'self'");
  assert.equal((await fetch(`${S.url}/a/${a.id}`, { headers: { "if-none-match": tag } })).status, 304);
  await call("PATCH", `/api/artifacts/${a.id}`, { title: "Other screens" });
  assert.equal((await fetch(`${S.url}/a/${a.id}`, { headers: { "if-none-match": tag } })).status, 200);
});

test("a title or words with markup in them are text, and \"$&\" is only that", async () => {
  const evil = `</title><script>alert(1)</script> $& $' "quoted"`;
  const a = await call("POST", "/api/artifacts", { type: "doc", title: evil });
  await call("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: 'See "><img src=x onerror=alert(2)> here' });
  const html = await page(a.id), plain = fs.readFileSync(path.join(ROOT, "viewer", "artifact.html"), "utf8");
  assert.equal((html.match(/<script/g) || []).length, (plain.match(/<script/g) || []).length);
  assert.doesNotMatch(html, /<img src=x|alert\(1\)<\/script>/);
  assert.ok(html.includes("&lt;/title&gt;&lt;script&gt;alert(1)&lt;/script&gt; $&amp; $&#39; &quot;quoted&quot; · OpenRender</title>"));
});

test("notes, comments and chat aren't in it; long words are cut at a word", async () => {
  const a = await call("POST", "/api/artifacts", { type: "slides", title: "Review" });
  await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Churn fell by half" }, notes: "Secret aside" }] });
  const html = await page(a.id);
  assert.match(content(html, "og:description"), /Churn fell by half/);
  assert.doesNotMatch(html, /Secret aside/);
  const d = describe({ type: "doc", title: "x" }, ["word ".repeat(100)]);
  assert.ok(d.length <= 201 && d.endsWith("word…"));
  assert.equal(describe({ type: "doc", title: "x" }, ["X", ""]), "A doc in OpenRender");
  assert.equal(describe({ type: "code", kind: "svg", title: "x" }), describe({ type: "code", kind: "svg", title: "x" }, []));
});

test("nothing of it for somebody who may not open it: no token, a made-up host, a sandboxed frame, and a shared server", async () => {
  const L = await startServer({ watch: false, browser: null, env: { OPENRENDER_ACCESS_TOKEN: "a-long-enough-token-0123456789" } });
  try {
    const auth = { authorization: "Bearer a-long-enough-token-0123456789" };
    const r = await fetch(`${L.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", ...auth }, body: JSON.stringify({ type: "doc", title: "Salary review" }) }), a = await r.json();
    for (const p of [`/a/${a.id}`, `/a/${a.id}/`, `/a/${a.id}/picture.jpg`, `/a/${a.id}?embed=1`]) {
      const no = await fetch(L.url + p, { redirect: "manual" }), text = await no.text();
      assert.ok(no.status !== 200 || !/Salary/.test(text), p);
      assert.doesNotMatch(text + JSON.stringify([...no.headers]), /Salary/, p);
    }
    assert.match(await page(a.id, L, auth), /<title>Salary review/);
    for (const h of [{ host: "evil.example" }, { origin: "null" }, { origin: "https://evil.example" }]) {
      const got = await raw(`${L.url}/a/${a.id}`, { ...h, ...auth });
      if (h.origin !== "https://evil.example") assert.notEqual(got.status, 200, JSON.stringify(h));
      assert.ok(!got.headers["access-control-allow-origin"], "another site can't read it");
    }
  } finally { await L.stop(); }
  // The hosted site's app: the page is the same for every render, also for who may open it.
  const secret = "s".repeat(40), H = await startServer({ watch: false, browser: null, secret });
  try {
    const made = H.app.store.create({ type: "doc", title: "Salary review" });
    const got = await raw(`${H.url}/a/${made.id}`, { "x-openrender-secret": secret });
    assert.equal(got.status, 200);
    assert.match(got.text, /<title>OpenRender<\/title>/);
    assert.equal((await raw(`${H.url}/a/${made.id}/picture.jpg`, { "x-openrender-secret": secret })).status, 404);
  } finally { await H.stop(); }
});

test("pageHead leaves the rest of the page as it is", () => {
  const html = "<html><head>\n<title>OpenRender</title>\n<link rel=\"icon\" href=\"/viewer/favicon.svg\" type=\"image/svg+xml\">\n</head><body>x</body></html>";
  const out = pageHead(html, { type: "sheet", title: "Q3", words: [], url: "http://h/a/1", picture: "http://h/a/1/picture.jpg" });
  assert.match(out, /og:image" content="http:\/\/h\/a\/1\/picture\.jpg"/);
  assert.match(out, /summary_large_image/);
  assert.ok(out.endsWith("\n</head><body>x</body></html>"));
});

test("its picture, taken when a link is previewed, of a doc and of a slide", { skip: !findBrowser() && "no Chrome on this computer" }, async () => {
  const B = await startServer({ watch: false });
  try {
    const a = await call("POST", "/api/artifacts", { type: "slides", title: "Deck" }, B);
    await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Hello" } }] }, B);
    assert.match(content(await page(a.id, B), "og:image"), new RegExp(`/a/${a.id}/picture\\.jpg$`));
    const r = await fetch(`${B.url}/a/${a.id}/picture.jpg`), buf = Buffer.from(await r.arrayBuffer());
    assert.equal(r.status, 200);
    assert.ok(buf.length > 1000);
    const doc = await call("POST", "/api/artifacts", { type: "doc", title: "Plan" }, B);
    const d = await fetch(`${B.url}/a/${doc.id}/picture.jpg`);
    assert.equal(d.status, 200, "a page without boards: the page itself, without its bars");
    assert.equal((await call("GET", `/api/artifacts/${doc.id}/activity`, null, B)).views ?? 0, 0);
    assert.equal((await call("GET", `/api/artifacts/${a.id}/activity`, null, B)).views ?? 0, 0, "taking it is no visit");
  } finally { await B.stop(); }
});

test("the page's styles all stand in its head: none waits for another to name it, which on a phone is a round trip of white screen", () => {
  const html = fs.readFileSync(path.join(ROOT, "viewer/artifact.html"), "utf8"), sheets = [...html.matchAll(/<link rel="stylesheet" href="\/viewer\/([\w-]+\.css)">/g)].map((m) => m[1]);
  assert.ok(sheets.length > 10 && sheets.indexOf("doc-art.css") === sheets.indexOf("doc.css") - 1, sheets.join(" "));
  for (const f of sheets) assert.doesNotMatch(fs.readFileSync(path.join(ROOT, "viewer", f), "utf8"), /@import/, f);
  assert.equal((html.match(/<link rel="stylesheet" href="https:/g) || []).length, 1, "the fonts in one request");
});
