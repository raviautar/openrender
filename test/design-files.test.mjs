// A design out as one .html, its source and a PowerPoint, and its source back in (lib/design-files.mjs).

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { spawn } from "node:child_process";
import { startServer as start, ROOT } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { zip, unzip, readZip, openZip, ZipTooBig } from "../lib/zip.mjs";
import { pptx } from "../lib/pptx.mjs";
import { scaled, slideSize, notesFor } from "../lib/design-pptx.mjs";
import { pixels, writePng, cutOut } from "../lib/png.mjs";
import { exportUrl, saveAs, downloaded } from "../mcp/file-tools.mjs";
import { asImported, diskName } from "../lib/design-out.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

async function startServer(opts = {}) {
  const s = await start({ watch: false, ...opts });
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
  return { base: s.url, call, dataDir: s.dataDir, close: s.stop };
}

const PNG = writePng(Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 0]), 2, 2);
const WOFF2 = Buffer.concat([Buffer.from("wOF2"), Buffer.alloc(60, 7)]);
const board = (inner, css = "", head = "") => `<!doctype html>\n<html><head><meta charset="utf-8"><script src="./support.js"></script>${head}</head><body><x-dc><helmet><style>${css}</style></helmet>${inner}</x-dc></body></html>`;

// The web, for these tests: a Google Fonts stylesheet with two ranges, its files, and nothing else.
const asked = [];
async function web(url) {
  asked.push(url);
  if (url.startsWith("https://fonts.googleapis.com/")) return { url, type: "text/css", buf: Buffer.from(`@font-face{font-family:'Inter';src:url(https://fonts.gstatic.com/cyr.woff2) format('woff2');unicode-range:U+0400-04FF}\n@font-face{font-family:'Inter';src:url(https://fonts.gstatic.com/lat.woff2) format('woff2');unicode-range:U+0000-00FF}`) };
  if (url === "https://fonts.gstatic.com/lat.woff2") return { url, type: "font/woff2", buf: WOFF2 };
  throw Object.assign(new Error("no"), { code: "ENOTFOUND" });
}

async function shop(s, { system = false } = {}) {
  const { call } = s;
  const d = (await call("POST", "/api/artifacts", { type: "design", title: `Bill's "Shop" / Round 2` })).body;
  let sys = null;
  if (system) {
    sys = (await call("POST", "/api/artifacts", { type: "design-system", title: "Brand" })).body;
    await call("PATCH", `/api/artifacts/${d.id}`, { designSystem: sys.id });
  }
  const put = (rel, body) => fetch(`${s.base}/api/artifacts/${d.id}/files/${rel.split("/").map(encodeURIComponent).join("/")}`, { method: "PUT", body });
  assert.equal((await put("assets/photo one.png", PNG)).status, 200);
  const ops = [
    { op: "page.add", page: { id: "p2", name: "Second / \"page\"" } },
    { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: 'Home / "first"', is_interactive: true }, html: board(`<h1>Hello</h1><img src="../assets/photo one.png"><img src="../assets/photo%20one.png"><img src="https://gone.example/x.png"><a href="Pay.dc.html">Pay</a><a href="Away.dc.html">Away</a>`, "body{background:url('../assets/photo one.png')}", `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter">`) },
    { op: "board.add", file: "Pay.dc.html", entry: { page: "p1", x: 500, y: 0, w: 390, h: 844, title: "Pay" }, html: board(`<p>Pay</p><script>window.x = "</scr" + "ipt>";</script><a href="Home.dc.html">Back</a>`) },
    { op: "board.add", file: "Away.dc.html", entry: { page: "p2", x: 0, y: 0, w: 1280, h: 800, title: "عربي" }, html: board(`<p dir="rtl">مرحبا</p>`) },
    { op: "note.add", id: "s1", note: { page: "p1", x: 0, y: 900, w: 240, text: "Linen first", fill: "yellow", locked: true } },
    { op: "note.add", id: "i1", note: { kind: "image", page: "p1", x: 300, y: 900, w: 100, h: 100, src: "assets/photo one.png", alt: "A photo" } },
    { op: "note.add", id: "a1", note: { kind: "arrow", page: "p1", x: 0, y: 0, x2: 10, y2: 10, from: "n:s1", to: "b:Pay.dc.html" } },
  ];
  const r = await call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  await call("POST", `/api/artifacts/${d.id}/comments`, { kind: "chat", text: "SECRET-CHAT" });
  return { d, sys };
}
const file = async (s, q) => { const r = await fetch(`${s.base}${q}`); return { status: r.status, buf: Buffer.from(await r.arrayBuffer()), ...downloaded(r.headers) }; };
// What the player reads, as it reads it: the table's marks put back into an artboard's document.
function opened(html) {
  const data = JSON.parse(/<script type="application\/json" id="design">([\s\S]*?)<\/script>/.exec(html)[1]);
  const full = (t) => t.replace(new RegExp(`or-${data.nonce}-(\\d+)\\.`, "g"), (_, i) => { const e = data.table[i]; return typeof e === "string" ? e : full(e.t); });
  return { data, doc: (f) => full(data.boards[f].doc) };
}

test("one HTML file: pictures, fonts and the shim inside, what's missing said, nothing private in it", async () => {
  const s = await startServer({ webFetch: web, browser: null });
  try {
    const { d } = await shop(s);
    const r = await file(s, `/api/artifacts/${d.id}/export?format=html`);
    assert.equal(r.status, 200);
    assert.equal(r.name, `Bill's _Shop_ _ Round 2.html`);
    const html = r.buf.toString("utf8"), { data, doc } = opened(html);
    const home = doc("Home.dc.html");
    assert.equal(home.split("data:image/png;base64,").length - 1, 3, "both pictures and the background");
    assert.equal(data.table.filter((e) => typeof e === "string" && e.startsWith("data:image/png")).length, 1, "kept once");
    assert.match(home, /font-family: ?'Inter'[\s\S]*data:font\/woff2;base64/);
    assert.ok(!home.includes("cyr.woff2") && !asked.some((u) => u.includes("cyr.woff2")), "letters nobody uses are left out");
    assert.ok(!/src="\.\/support\.js"/.test(home) && home.includes("oa-board"), "the shim is inside");
    assert.ok(home.includes('src="https://gone.example/x.png"'), "what can't be had stays as it was");
    assert.deepEqual(r.left.map((l) => [l.what, l.boards]), [["A file from gone.example", ['Home / "first"']]]);
    assert.ok(html.includes("Not inside:"));
    for (const no of ["SECRET-CHAT", s.dataDir, os.homedir(), "openrender.invalid", d.id]) assert.ok(!html.includes(no), no);
    assert.match(data.notes.n1.src, /^or-/);
    assert.equal(data.notes.n2.from, "n:n0");
    // The page's own scripts run as they are written: each one parses.
    for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(m[1]);
    assert.doesNotThrow(() => opened(html).doc("Pay.dc.html"));

    const one = await file(s, `/api/artifacts/${d.id}/export?format=html&board=Home.dc.html`);
    assert.deepEqual(Object.keys(opened(one.buf.toString("utf8")).data.boards), ["Home.dc.html"]);
    assert.ok(one.left.some((l) => l.what.startsWith("Links to")));
    const page = opened((await file(s, `/api/artifacts/${d.id}/export?format=html&page=p1`)).buf.toString("utf8")).data;
    assert.deepEqual(Object.keys(page.boards).sort(), ["Home.dc.html", "Pay.dc.html"]);
    assert.equal((await file(s, `/api/artifacts/${d.id}/export?format=html&board=no.dc.html`)).status, 404);
    assert.equal((await file(s, `/api/artifacts/${d.id}/export?format=pptx`)).status, 501, "PowerPoint needs the browser");
  } finally { await s.close(); }
});

test("a board can't pull another render's or the server's files into its export", async () => {
  const s = await startServer({ webFetch: web, browser: null });
  try {
    const other = (await s.call("POST", "/api/artifacts", { type: "design", title: "Other" })).body;
    const d = (await s.call("POST", "/api/artifacts", { type: "design", title: "Mine" })).body;
    const refs = [`/a/${other.id}/files/project/canvas.json`, "../../artifact.json", "./canvas.json", "../comments.json", `/api/artifacts/${other.id}`, "/a/../../etc/passwd", "file:///etc/passwd"];
    await s.call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 100, h: 100 }, html: board(refs.map((r) => `<img src="${r}">`).join("")) }] });
    const r = await file(s, `/api/artifacts/${d.id}/export?format=html`);
    const { data } = opened(r.buf.toString("utf8"));
    assert.equal(data.table.filter((e) => typeof e === "string").length, 0);
    assert.ok(r.left.length > 0);
  } finally { await s.close(); }
});

test("an export follows no link out, takes no guessed name, and finds a copied board's picture by its hash", async () => {
  const s = await startServer({ webFetch: web, browser: null });
  try {
    const other = (await s.call("POST", "/api/artifacts", { type: "design", title: "Other" })).body;
    const put = (id, rel, body) => fetch(`${s.base}/api/artifacts/${id}/files/${rel}`, { method: "PUT", body });
    const hash = crypto.createHash("sha256").update(PNG).digest("hex").slice(0, 32), secret = "ab".repeat(16);
    await put(other.id, "assets/logo.png", PNG);
    await put(other.id, `assets/${hash}.png`, PNG);
    const d = (await s.call("POST", "/api/artifacts", { type: "design", title: "Mine" })).body;
    await put(d.id, "assets/own.png", PNG);
    fs.writeFileSync(path.join(s.dataDir, "outside.png"), "SECRET-OUTSIDE");
    fs.symlinkSync(path.join(s.dataDir, "outside.png"), path.join(s.dataDir, "artifacts", d.id, "assets", `${secret}.png`));
    const make = (file, inner) => ({ op: "board.add", file, entry: { x: 0, y: 0, w: 100, h: 100 }, html: board(inner) });
    await s.call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [make("Link.dc.html", `<img src="/_blob/${secret}"><img src="../assets/${secret}.png">`), make("Guess.dc.html", '<img src="/_blob/logo">'), make("Copied.dc.html", `<img src="../assets/${hash}.png">`), make("Own.dc.html", '<img src="/_blob/own">')] });
    const r = await file(s, `/api/artifacts/${d.id}/export?format=html`), html = r.buf.toString("utf8"), { doc } = opened(html);
    const b64 = Buffer.from("SECRET-OUTSIDE").toString("base64").slice(0, 16);
    assert.ok(!html.includes(b64) && !html.includes("SECRET-OUTSIDE"));
    const z = await file(s, `/api/artifacts/${d.id}/export?format=source`);
    for (const f of readZip(z.buf)) assert.ok(!f.data.includes("SECRET-OUTSIDE"), f.name);
    assert.ok(!doc("Guess.dc.html").includes("data:image/png"), "a guessed name finds nothing");
    assert.ok(doc("Copied.dc.html").includes("data:image/png"), "a copied board keeps its picture");
    assert.ok(doc("Own.dc.html").includes("data:image/png"), "its own, by name");
  } finally { await s.close(); }
});

test("a code render's file keeps its own rules when a design names it, and the other way round", async () => {
  const s = await startServer({ browser: null });
  try {
    const put = (id, rel, body) => fetch(`${s.base}/api/artifacts/${id}/files/${rel}`, { method: "PUT", body });
    const get = async (p) => { const r = await fetch(s.base + p); return { status: r.status, type: r.headers.get("content-type"), csp: r.headers.get("content-security-policy") || "", open: r.headers.get("access-control-allow-origin"), text: await r.text() }; };
    const code = (await s.call("POST", "/api/artifacts", { type: "html", title: "Code" })).body, d = (await s.call("POST", "/api/artifacts", { type: "design", title: "Design" })).body;
    const [svg, png, page, mine] = ["a1", "b2", "c3", "d4"].map((x) => x.repeat(16)), evil = '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/artifacts")</script></svg>';
    assert.equal((await put(code.id, `assets/${svg}.svg`, evil)).status, 200);
    await put(code.id, `assets/${png}.png`, PNG);
    await put(d.id, `assets/${page}.html`, "<script>1</script>");
    await put(d.id, `assets/${mine}.svg`, evil);
    const locked = (r, what) => { assert.equal(r.status, 200, what); assert.match(r.csp, /default-src 'none'; sandbox$/, what); assert.equal(r.open, null, what); };
    // Held by the code render: its SVG is never a page, by a design's address or by its name alone.
    for (const p of [`/a/${d.id}/files/assets/${svg}.svg`, `/_blob/${svg}`]) { const r = await get(p); locked(r, p); assert.match(r.type, /^text\/plain/, p); }
    const pic = await get(`/a/${d.id}/files/assets/${png}.png`);
    locked(pic, "its picture"); assert.match(pic.type, /^image\/png/);
    // Asked for by the code render.
    const r = await get(`/a/${code.id}/files/assets/${mine}.svg`);
    locked(r, "a design's"); assert.match(r.type, /^text\/plain/);
    // Between designs an SVG is a picture, in the sandbox every file of a board has; a page is no picture.
    const other = (await s.call("POST", "/api/artifacts", { type: "design", title: "Other" })).body;
    const fine = await get(`/a/${other.id}/files/assets/${mine}.svg`);
    assert.match(fine.type, /^image\/svg/); assert.match(fine.csp, /^sandbox/);
    assert.equal((await get(`/a/${other.id}/files/assets/${page}.html`)).status, 404);
    assert.equal((await get(`/a/${other.id}/files/assets/${page}.png`)).status, 404);
  } finally { await s.close(); }
});

test("a web font an artboard's own style imports is inside, and not said to be missing", async () => {
  const s = await startServer({ webFetch: web, browser: null });
  try {
    const d = (await s.call("POST", "/api/artifacts", { type: "design", title: "Font" })).body;
    await s.call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300 }, html: board("<p>Hello</p>", `@import url("https://fonts.googleapis.com/css2?family=Inter"); p{font-family:'Inter'}`) }] });
    const r = await fetch(`${s.base}/api/artifacts/${d.id}/export?format=html`);
    assert.equal(r.status, 200);
    assert.match(opened(await r.text()).doc("A.dc.html"), /data:font\/woff2;base64/, "the font is inside");
    assert.doesNotMatch(decodeURIComponent(r.headers.get("x-openrender-left-out") || ""), /Inter/);
  } finally { await s.close(); }
});

test("stylesheets that import each other end, and an @import keeps its layer, supports and media", async () => {
  const s = await startServer({ webFetch: web, browser: null });
  try {
    const d = (await s.call("POST", "/api/artifacts", { type: "design", title: "x".repeat(119) + "😀 y" })).body;
    const put = (rel, body) => fetch(`${s.base}/api/artifacts/${d.id}/files/${rel}`, { method: "PUT", body });
    await put("project/a.css", '@import "b.css"; .a{color:red}');
    await put("project/b.css", '@import "a.css"; .b{color:blue}');
    await s.call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 100, h: 100 }, html: board("<p>hi</p>", "", '<link rel="stylesheet" href="a.css"><link rel="stylesheet" href="b.css">') }] });
    const r = await file(s, `/api/artifacts/${d.id}/export?format=html`);
    assert.equal(r.status, 200, r.buf.toString("utf8").slice(0, 200));
    const doc = opened(r.buf.toString("utf8")).doc("A.dc.html");
    assert.ok(doc.includes(".a{color:red}") && doc.includes(".b{color:blue}"));
    assert.equal(r.name, "x".repeat(119) + "😀.html", "an emoji isn't cut in half");
  } finally { await s.close(); }
  assert.equal(asImported("S", ""), "S");
  assert.equal(asImported("S", "print"), "@media print {\nS\n}");
  assert.equal(asImported("S", "layer(base)"), "@layer base {\nS\n}");
  assert.equal(asImported("S", "layer supports(not (display: grid)) screen and (min-width: 1px)"), "@layer  {\n@supports (not (display: grid)) {\n@media screen and (min-width: 1px) {\nS\n}\n}\n}");
  assert.doesNotThrow(() => encodeURIComponent(diskName("\ud83d alone")));
});

test("an import leaves plain words alone, and one that fails takes its design system away again", async () => {
  const s = await startServer({ browser: null });
  try {
    const mine = (await s.call("POST", "/api/artifacts", { type: "design", title: "Mine" })).body;
    for (const n of ["logo", "1"]) await fetch(`${s.base}/api/artifacts/${mine.id}/files/assets/${n}.png`, { method: "PUT", body: PNG });
    const canvas = { pages: [{ id: "p1", name: "P" }], boards: { "A.dc.html": { page: "p1", x: 1, y: 11, w: 100, h: 100 } }, notes: {} };
    const html = board('<p class="logo">Our logo, 1 of 1</p><img src="../assets/logo.png">');
    const send = async (more) => { const r = await fetch(`${s.base}/api/artifacts/import`, { method: "POST", body: zip([{ name: "project/canvas.json", data: JSON.stringify(canvas) }, { name: "project/A.dc.html", data: html }, ...more]) }); return { status: r.status, body: await r.json() }; };
    const r = await send([{ name: "assets/logo.png", data: "other" }, { name: "assets/1.png", data: "other" }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await file(s, `/a/${r.body.id}/files/project/A.dc.html`)).buf.toString("utf8"), html);
    assert.equal((await file(s, `/a/${r.body.id}/files/assets/logo.png`)).buf.toString("utf8"), "other");
    const list = async () => (await s.call("GET", "/api/artifacts")).body;
    const before = JSON.stringify(await list()).length;
    // A file where a folder has to be: the writing fails after the design system was made.
    const bad = await send([{ name: "openrender.json", data: JSON.stringify({ type: "design", designSystem: { id: "gone1", title: "Brand" } }) }, { name: "design-system.zip", data: zip([{ name: "README.md", data: "# Brand" }]) }, { name: "assets/x", data: "a" }, { name: "assets/x/y.png", data: "b" }]);
    assert.equal(bad.status, 400);
    assert.ok(!JSON.stringify(bad.body).includes(s.dataDir));
    assert.equal(JSON.stringify(await list()).length, before, "nothing left behind");
  } finally { await s.close(); }
});

test("the source comes back as the same design, its design system with it", async () => {
  const s = await startServer({ browser: null }), t = await startServer({ browser: null });
  try {
    const { d, sys } = await shop(s, { system: true });
    const z = await file(s, `/api/artifacts/${d.id}/export?format=source`);
    assert.equal(z.name, `Bill's _Shop_ _ Round 2.zip`);
    const parts = unzip(z.buf);
    assert.ok(parts["project/canvas.json"] && parts["assets/photo one.png"] && parts["design-system.zip"]);
    assert.ok(!Object.keys(parts).some((n) => /comments|artifact\.json|timer|history/.test(n)));
    assert.ok(!Object.values(parts).some((b) => b.includes("SECRET-CHAT")));
    for (const at of [s, t]) {
      const res = await fetch(`${at.base}/api/artifacts/import`, { method: "POST", body: z.buf });
      const r = await res.json();
      assert.equal(res.status, 201, JSON.stringify(r));
      assert.deepEqual(r.skipped, []);
      // Beside the design it came from it says it is the import (test/design-import-named.test.mjs); on another computer it is the same.
      assert.equal(r.title, at === s ? `${d.title} (imported)` : d.title);
      const was = (await s.call("GET", `/api/artifacts/${d.id}/canvas`)).body.canvas, now = (await at.call("GET", `/api/artifacts/${r.id}/canvas`)).body.canvas;
      assert.deepEqual({ ...now, title: was.title }, was);
      for (const f of ["project/Home.dc.html", "assets/photo one.png"]) assert.deepEqual((await file(at, `/a/${r.id}/files/${f.split("/").map(encodeURIComponent).join("/")}`)).buf, parts[f]);
      const meta = (await at.call("GET", `/api/artifacts/${r.id}`)).body;
      if (at === s) assert.equal(meta.designSystem, sys.id, "the system that is here already");
      else { assert.ok(meta.designSystem && meta.designSystem !== sys.id); assert.equal((await at.call("GET", `/api/artifacts/${meta.designSystem}`)).body.title, "Brand"); }
      assert.equal((await at.call("GET", `/api/artifacts/${r.id}/versions`)).body.length, 1);
    }
    const again = await (await fetch(`${s.base}/api/artifacts/import?title=Other%20name&file=x.zip`, { method: "POST", body: z.buf })).json();
    assert.equal(again.title, "Other name", "a title asked for is the one it gets");
  } finally { await s.close(); await t.close(); }
});

// A zip as the Finder makes it: sizes and CRC after each file (a data descriptor), one folder round it all.
function finderZip(files) {
  const locals = [], centrals = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name), body = zlib.deflateRawSync(f.data), crc = zlib.crc32 ? zlib.crc32(f.data) : null;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(8, 6); l.writeUInt16LE(8, 8); l.writeUInt16LE(name.length, 26);
    const dd = Buffer.alloc(16); dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(body.length, 8); dd.writeUInt32LE(f.data.length, 12);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 8); c.writeUInt16LE(8, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(f.data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
    locals.push(l, name, body, dd); centrals.push(c, name); at += 46 + name.length + body.length;
  }
  const size = centrals.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

test("a folder of artboards zipped by hand comes in; a bad zip is refused in plain words", { skip: !zlib.crc32 }, async () => {
  const s = await startServer({ browser: null });
  const bring = async (buf, q = "") => { const r = await fetch(`${s.base}/api/artifacts/import${q}`, { method: "POST", body: buf }); return { status: r.status, body: await r.json() }; };
  try {
    const r = await bring(finderZip([{ name: "My app/One.dc.html", data: Buffer.from(board("<div style=\"width:390px;height:844px\">1</div>")) }, { name: "My app/Two.dc.html", data: Buffer.from(board("2")) }, { name: "__MACOSX/My app/._One.dc.html", data: Buffer.from("x") }]), "?title=My%20app");
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.title, "My app");
    const c = (await s.call("GET", `/api/artifacts/${r.body.id}/canvas`)).body.canvas;
    assert.deepEqual(Object.values(c.boards).map((b) => [b.x, b.w, b.h]), [[0, 390, 844], [470, 1280, 800]]);
    for (const [buf, say] of [[Buffer.from("hello"), /isn't a \.zip/], [zip([{ name: "a.txt", data: "x" }]), /no design/], [zip([{ name: "project/canvas.json", data: "{" }]), /damaged/]]) {
      const b = await bring(buf);
      assert.equal(b.status, 400);
      assert.match(b.body.error, say);
    }
    const before = (await s.call("GET", "/api/artifacts")).body.length;
    const big = zip([{ name: "project/a.txt", data: Buffer.alloc(60 << 20) }], { deflate: true });
    assert.match((await bring(big)).body.error, /60 MB unpacked, and a file in it can be at most 50 MB/);
    assert.equal((await s.call("GET", "/api/artifacts")).body.length, before, "nothing half made is left");
  } finally { await s.close(); }
});

test("an import is taken apart with care: names, unknown things, and a picture posing as another's", async () => {
  const s = await startServer({ browser: null });
  try {
    const hash = crypto.createHash("sha256").update(PNG).digest("hex").slice(0, 32);
    const mine = (await s.call("POST", "/api/artifacts", { type: "design", title: "Mine" })).body;
    await fetch(`${s.base}/api/artifacts/${mine.id}/files/assets/${hash}.png`, { method: "PUT", body: PNG });
    const fake = Buffer.concat([PNG, Buffer.from("not it")]);
    const canvas = { title: "T", pages: [{ id: "x", name: "X" }], boards: { "A.dc.html": { page: "nope", x: 0, y: 0, w: 100, h: 100 }, "B.dc.html": { x: "left" }, "../C.dc.html": { x: 0, y: 0, w: 1, h: 1 }, "Gone.dc.html": { x: 0, y: 0, w: 10, h: 10 } },
      order: ["A.dc.html"], notes: { ok: { x: 1, y: 2, text: "hi", locked: true }, bad: { kind: "laser", x: 1, y: 1 }, img: { kind: "image", x: 0, y: 0, w: 5, h: 5, src: "https://evil.example/x.png" } }, noteOrder: [] };
    const buf = zip([{ name: "openrender.json", data: JSON.stringify({ openrender: 1, type: "design", title: "T", designSystem: { id: "../../x" } }) }, { name: "project/canvas.json", data: JSON.stringify(canvas) },
      { name: "project/A.dc.html", data: board(`<img src="/_blob/${hash}">`) }, { name: "project/B.dc.html", data: board("b") }, { name: "../../evil.txt", data: "x" }, { name: "project/../../evil2.txt", data: "x" }, { name: "artifact.json", data: "{}" },
      { name: "project/comments.json", data: "{}" }, { name: `assets/${hash}.png`, data: fake }]);
    const res = await fetch(`${s.base}/api/artifacts/import`, { method: "POST", body: buf });
    const r = await res.json();
    assert.equal(res.status, 201, JSON.stringify(r));
    const c = (await s.call("GET", `/api/artifacts/${r.id}/canvas`)).body.canvas;
    assert.deepEqual(Object.keys(c.boards), ["A.dc.html"]);
    assert.deepEqual(Object.keys(c.notes), ["ok"]);
    assert.equal(c.boards["A.dc.html"].page, "x");
    const said = r.skipped.join("\n");
    for (const w of ["evil.txt", "evil2.txt", "B.dc.html", "Gone.dc.html", "laser", "design system"]) assert.ok(said.includes(w), `${w} in ${said}`);
    assert.deepEqual((await file(s, `/_blob/${hash}`)).buf, PNG, "the picture others use is still theirs");
    const html = (await file(s, `/a/${r.id}/files/project/A.dc.html`)).buf.toString("utf8");
    const own = /_blob\/([0-9a-f]{32})/.exec(html)[1];
    assert.notEqual(own, hash);
    assert.deepEqual((await file(s, `/_blob/${own}`)).buf, fake);
  } finally { await s.close(); }
});

test("readZip: folders left out, a wrong CRC, a password and a bomb refused", () => {
  const buf = zip([{ name: "a/b.txt", data: "hello ".repeat(50) }], { deflate: true });
  assert.deepEqual(readZip(buf).map((f) => f.name), ["a/b.txt"]);
  const bad = Buffer.from(buf); bad[40] ^= 255;
  assert.throws(() => readZip(bad), /damaged/);
  assert.throws(() => readZip(buf, { one: 10 }), /at most/);
  assert.throws(() => readZip(buf, { files: 0 }), /more than/);
  assert.throws(() => readZip(buf, { max: 100 }), /unpacks to .* at most/);
  // Nothing is unpacked to find that out, and a list that lies is stopped at the size it gives.
  const bomb = zip([{ name: "a", data: Buffer.alloc(40 << 20) }, { name: "b", data: Buffer.alloc(40 << 20) }], { deflate: true });
  assert.throws(() => openZip(bomb), (e) => e instanceof ZipTooBig && /times its own size/.test(e.message));
  const lying = Buffer.from(bomb), list = lying.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  lying.writeUInt32LE(10, list + 24); lying.writeUInt32LE(10, list + 46 + 1 + 24);
  const [a] = openZip(lying), heap = process.memoryUsage().arrayBuffers;
  assert.throws(() => a.read(), /damaged/);
  assert.ok(process.memoryUsage().arrayBuffers - heap < 4 << 20);
  // Sizes in the extra field, as programs that write as they go put them (zip64).
  const at = buf.indexOf(Buffer.from([0x50, 0x4b, 1, 2])), name = 7, extra = Buffer.alloc(20);
  extra.writeUInt16LE(1, 0); extra.writeUInt16LE(16, 2); extra.writeBigUInt64LE(BigInt(buf.readUInt32LE(at + 24)), 4); extra.writeBigUInt64LE(BigInt(buf.readUInt32LE(at + 20)), 12);
  const wide = Buffer.concat([buf.subarray(0, at + 46 + name), extra, buf.subarray(at + 46 + name)]);
  wide.writeUInt32LE(0xffffffff, at + 20); wide.writeUInt32LE(0xffffffff, at + 24); wide.writeUInt16LE(20, at + 30);
  assert.equal(readZip(wide)[0].data.toString(), "hello ".repeat(50));
});

test("PNG pieces: cut out, with the see-through edge gone", () => {
  const px = Buffer.alloc(10 * 10 * 4);
  for (const [x, y] of [[3, 4], [5, 6]]) px.set([9, 8, 7, 255], (y * 10 + x) * 4);
  const img = pixels(writePng(px, 10, 10));
  assert.deepEqual(img.px, px);
  const c = cutOut(img, 1, 1, 8, 8);
  assert.deepEqual([c.x, c.y, c.w, c.h], [3, 4, 3, 3]);
  assert.equal(pixels(c.png).px[3], 255);
  assert.equal(cutOut(img, 7, 7, 3, 3), null);
});

test("PowerPoint for designs: the slide size, the fit, the notes, gradients, shadows and right to left", () => {
  const z = slideSize([{ w: 390, h: 844 }, { w: 1280, h: 800 }, { w: 390, h: 844 }]);
  assert.deepEqual([z.w, z.h], [887, 1920]);
  const at = z.of({ w: 1280, h: 800 });
  assert.ok(Math.abs(at.k - 887 / 1280) < 1e-9 && at.dx === 0 && at.dy > 600);
  const it = scaled({ kind: "text", x: 10, y: 10, w: 100, h: 20, size: 10, pad: [1, 1, 1, 1], paras: [{ runs: [{ text: "a", size: 10, spacing: 1 }] }] }, 2, 5, 0);
  assert.deepEqual([it.x, it.w, it.size, it.pad[0], it.paras[0].runs[0].size], [25, 200, 20, 2, 20]);
  const d = { boards: { "a.dc.html": { x: 0, y: 0, w: 100, h: 100 }, "b.dc.html": { x: 500, y: 0, w: 100, h: 100 } }, canvas: { notes: { n: { x: 480, y: 120, w: 50, text: "near b" }, m: { x: 0, y: 200, text: "  " } }, noteOrder: ["n"] }, pageOf: () => "p" };
  assert.deepEqual([...notesFor(d, ["a.dc.html", "b.dc.html"])], [["b.dc.html", "near b"]]);
  const parts = unzip(pptx({ w: 887, h: 1920, slides: [{ bg: "#000", notes: "say", items: [
    { kind: "shape", geom: "rect", x: 0, y: 0, w: 10, h: 10, grad: { angle: 90, stops: [{ color: "rgb(1, 2, 3)", at: 0 }, { color: "rgba(1, 2, 3, 0)", at: 100 }] }, shadow: { color: "rgba(0, 0, 0, 0.5)", dx: 0, dy: 4, blur: 8 } },
    { kind: "text", rtl: true, align: "right", x: 0, y: 0, w: 100, h: 40, paras: [{ runs: [{ text: "مرحبا", font: "Arial", size: 20, color: "#fff" }] }] },
    { kind: "pic", data: PNG, alt: 'a "b" <c>', x: 0, y: 0, w: 10, h: 10 }] }] }));
  const x = parts["ppt/slides/slide1.xml"].toString("utf8");
  assert.match(x, /<a:gs pos="100000"><a:srgbClr val="010203"><a:alpha val="0"\/>/);
  assert.match(x, /<a:lin ang="0" scaled="0"\/>/);
  assert.match(x, /<a:outerShdw blurRad="50800" dist="25400" dir="5400000"/);
  assert.match(x, /<a:pPr algn="r" rtl="1"[ >]/);
  assert.match(x, /descr="a &quot;b&quot; &lt;c&gt;"/);
  assert.ok(!parts["ppt/presentation.xml"].includes("screen4x3"));
});

test("PowerPoint from a real browser: words stay words, a drawing is a picture, notes kept", { skip: !findBrowser(), timeout: 120000 }, async () => {
  const s = await startServer();
  try {
    const d = (await s.call("POST", "/api/artifacts", { type: "design", title: "Deck / me" })).body;
    const svg = `<svg width="80" height="80"><circle cx="40" cy="40" r="40" fill="#f00"/></svg>`;
    await s.call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "A" }, html: board(`<h1 style="margin:20px">Real words</h1>${svg}<p dir="rtl">مرحبا</p>`, "body{margin:0;background:#101010;color:#fff}") },
      { op: "board.add", file: "B.dc.html", entry: { x: 500, y: 0, w: 390, h: 844, title: "B" }, html: "<!doctype html><body>no shim here</body>" },
      { op: "note.add", note: { x: 0, y: 900, w: 200, text: "Say hello" } }] });
    const r = await file(s, `/api/artifacts/${d.id}/export?format=pptx`);
    assert.equal(r.status, 200);
    assert.equal(r.name, "Deck _ me.pptx");
    const parts = unzip(r.buf), one = parts["ppt/slides/slide1.xml"].toString("utf8"), two = parts["ppt/slides/slide2.xml"].toString("utf8");
    assert.match(one, /<a:t>Real words<\/a:t>/);
    assert.match(one, /rtl="1"/);
    assert.equal(one.split("<p:pic>").length - 1, 1);
    assert.match(one, /<p:bg><p:bgPr><a:solidFill><a:srgbClr val="101010">/);
    const pic = pixels(parts["ppt/media/image1.png"]);
    assert.ok(Math.abs(pic.w - 240) < 3 && Math.abs(pic.h - 240) < 3, "cut to the drawing, three times its size");
    assert.deepEqual([...pic.px.subarray(0, 4)], [0, 0, 0, 0], "see-through outside it");
    // A board without the board shim gets it in its frame (lib/http.mjs shimmed, since 441b0399), so its words stay words too,
    // and it isn't said to have gone over as a picture.
    assert.match(two, /<a:t>no shim here<\/a:t>/, two.slice(0, 2500));
    assert.ok(!r.left.some((l) => l.boards.includes("B")), JSON.stringify(r.left));
    assert.match(parts["ppt/notesSlides/notesSlide1.xml"].toString("utf8"), /Say hello/);
  } finally { await s.close(); }
});

test("agents: the address per kind, what a kind doesn't have, and never over a file that is there", () => {
  assert.equal(exportUrl({ id: "a", type: "design" }, {}).url, "/api/artifacts/a/export?format=html");
  assert.match(exportUrl({ id: "a", type: "doc" }, { format: "txt" }).url, /doc\/export\?format=txt/);
  assert.equal(exportUrl({ id: "a", type: "design" }, { format: "png", board: "H.dc.html" }).url, "/api/artifacts/a/export?board=H.dc.html");
  assert.equal(exportUrl({ id: "a", type: "design" }, { format: "pdf", board: "H.dc.html" }).url, "/api/artifacts/a/export?format=pdf&board=H.dc.html", "one board, a page its size");
  assert.throws(() => exportUrl({ id: "a", type: "design" }, { format: "pdf", page: "p2" }), /one board as a page its own size/);
  assert.equal(exportUrl({ id: "a", type: "sheet" }, { format: "csv" }).url, "/api/artifacts/a/sheet/export?format=csv");
  assert.throws(() => exportUrl({ id: "a", type: "design" }, { format: "docx" }), /exports as html/);
  assert.throws(() => exportUrl({ id: "a", type: "design" }, { format: "source", board: "x" }), /whole design/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-out-"));
  try {
    assert.equal(saveAs(Buffer.from("1"), "a b.html", dir), path.join(dir, "a b.html"));
    assert.equal(saveAs(Buffer.from("2"), "a b.html", dir), path.join(dir, "a b (2).html"));
    assert.equal(saveAs(Buffer.from("3"), "x.pptx", path.join(dir, "deck")), path.join(dir, "deck.pptx"));
    assert.equal(fs.readFileSync(path.join(dir, "a b.html"), "utf8"), "1");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("MCP and the CLI: a design out to a file and back in; on the hosted site a link instead", async () => {
  const s = await startServer({ browser: null, webFetch: web }), dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-agent-"));
  try {
    const { d } = await shop(s);
    const client = { async call(method, p, body, { raw, type, file: whole } = {}) {
      const r = await fetch(s.base + p, { method, headers: body ? { "content-type": type || "application/json" } : {}, body: body ? (type ? body : JSON.stringify(body)) : undefined });
      if (!r.ok) throw new Error((await r.json()).error);
      if (whole) return { body: Buffer.from(await r.arrayBuffer()), ...downloaded(r.headers) };
      return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
    } };
    const T = makeTools({ client, link: (p) => `http://or.test${p}` });
    assert.match(await T.call("export_artifact", { id: d.id, path: `${dir}/` }), /Saved .*Round 2\.html \(\d+ KB\)\nWhat did not come along[\s\S]*gone\.example/);
    assert.match(await T.call("export_artifact", { id: d.id, format: "source", path: path.join(dir, "mine.zip") }), /mine\.zip/);
    assert.match(await T.call("import_design", { path: path.join(dir, "mine.zip") }), /Made the design "Bill's "Shop" \/ Round 2 \(imported\)" \(\w+\): 3 artboards on 2 pages\nhttp:\/\/or\.test\/a\//);
    await assert.rejects(T.call("export_artifact", { id: d.id, format: "docx" }), /exports as html/);
    await assert.rejects(T.call("import_design", { path: path.join(dir, "nope.zip") }), /there is no file .*nope\.zip/);
    const note = JSON.parse(await T.call("add_note", { id: d.id, kind: "image", x: 1, y: 2, w: 30, h: 40, src: "assets/photo one.png", alt: "A photo" }));
    assert.ok(note.id || note.note);
    await assert.rejects(T.call("add_note", { id: d.id, kind: "image", x: 1, y: 2 }), /a image needs|an image needs/);
    const H = makeTools({ client, link: (p) => `https://site.test${p}`, platform: "hosted" });
    assert.match(await H.call("export_artifact", { id: d.id, format: "source" }), /https:\/\/site\.test\/api\/artifacts\/\w+\/export\?format=source/);
    await assert.rejects(H.call("import_design", { path: "/etc/passwd" }), /can't be read from here/);

    const cli = (...args) => new Promise((resolve) => {
      const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: s.base, OPENRENDER_PUBLIC_URL: "" }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", err = "";
      p.stdout.on("data", (b) => (out += b)); p.stderr.on("data", (b) => (err += b));
      p.on("close", (code) => resolve({ code, out, err }));
    });
    const out = await cli("export", d.id, "html", "--board", "Pay.dc.html", "--to", dir);
    assert.equal(out.code, 0, out.err);
    assert.match(out.out, /Pay\.html\nleft out: Links to “Home \/ "first"”/);
    assert.match((await cli("import", path.join(dir, "mine.zip"), "Again")).out, /Made the design/);
    assert.equal((await cli("export", d.id, "pdf", "--page", "p1")).code, 1);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); await s.close(); }
});
