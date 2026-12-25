// A web page, a React component or a Mermaid diagram brought in from its file (lib/code-in.mjs): it is the code render it
// is, under the page's own name, what lies beside it is named, and its code counts as written outside OpenRender.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { ROOT, startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { besideIt, isCodeFile, pageTitle } from "../lib/code-in.mjs";
import { canImport, whyNot } from "../viewer/import-kinds.js";

const PAGE = `<!doctype html>\n<html><head><title>Street party &amp; quiz</title><link rel="stylesheet" href="style.css"><script src="https://cdn.example/x.js"></script></head>\n<body><h1>Party</h1><img src='pics/map.png'><img src="data:image/png;base64,AA=="><script>const a = "<img src='made.png'>";</script></body></html>\n`;

test("which files, a page's own name, and what lies beside it", () => {
  for (const n of ["a.html", "a.HTM", "b.jsx", "b.tsx", "c.mmd", "c.mermaid"]) assert.ok(isCodeFile(n) && canImport({ name: n }), n);
  for (const n of ["a.js", "a.css", "a.py", "html", "a.html.zip"]) assert.ok(!isCodeFile(n), n);
  assert.equal(pageTitle(PAGE), "Street party & quiz");
  for (const t of ["Document", " untitled ", "Vite + React", ""]) assert.equal(pageTitle(`<title>${t}</title>`), "", t);
  assert.equal(pageTitle("<svg><title>Icon</title></svg><title>Shop</title>"), "Shop");
  assert.equal(pageTitle("<title>&#99999999;&#0;ok</title>"), "&#99999999;ok");
  assert.deepEqual(besideIt(PAGE), ["style.css", "pics/map.png"]);
  assert.deepEqual(besideIt(`<a href="other.html"></a><img src="{{logo.png}}"><img src="//x.example/a.png">`), []);
});

test("a page that stops in the middle of a script, with thousands of tags in its words, is read at once", () => {
  const cut = '<title>App</title><img src="a.png"><script>' + 'a("<script>", "<svg>");\n'.repeat(60000), t = performance.now();
  assert.equal(pageTitle(cut), "App");
  assert.deepEqual(besideIt(cut), ["a.png"]);
  assert.ok(performance.now() - t < 1000, `${Math.round(performance.now() - t)} ms`);      // (it took 20 s)
});

test("a page, a component and a diagram come in as they are, and one Undo's worth of render each", async (t) => {
  const s = await startServer(); t.after(() => s.stop());
  const bring = async (name, text, q = "") => { const r = await fetch(`${s.url}/api/artifacts/import?file=${encodeURIComponent(name)}${q}`, { method: "POST", headers: { origin: s.url, "content-type": "application/zip" }, body: text }); return { status: r.status, ...(await r.json()) }; };
  const read = async (id) => (await fetch(`${s.url}/api/artifacts/${id}/code`)).json();
  const page = await bring("party.html", PAGE);
  assert.deepEqual([page.status, page.type, page.kind, page.title, page.made], [201, "code", "html", "Street party & quiz", [page.id]]);
  assert.match(page.skipped[0], /2 files the page loads from beside it didn't come with it: style\.css, pics\/map\.png\./);
  const c = await read(page.id);
  assert.equal(c.text, PAGE);
  assert.deepEqual(c.author, { name: "Brought in from a file", kind: "file" });
  const ask = await (await fetch(`${s.url}/api/artifacts/${page.id}/runtime/ask`, { method: "POST", headers: { origin: s.url, "content-type": "application/json" }, body: JSON.stringify({ what: "claude", hash: c.hash }) })).json();
  assert.notEqual(ask.author?.kind, "person", "a question about it doesn't say the person wrote it");
  const part = await bring("expense-tracker.tsx", `import { useState } from "react";\nexport default function App() { const [n, set] = useState<number>(0); return <button onClick={() => set(n + 1)}>{n}</button>; }\n`);
  assert.deepEqual([part.kind, part.title, part.skipped], ["react", "expense-tracker", []]);
  assert.equal((await read(part.id)).language, "tsx");
  assert.equal((await bring("flow.mmd", "flowchart LR\n  A --> B\n")).kind, "mermaid");
  const wide = await bring("old.html", Buffer.from("\ufeff<title>Caf\u00e9</title><p>x</p>", "utf16le"));
  assert.equal(wide.title, "Caf\u00e9");
  // what isn't one
  const before = (await (await fetch(`${s.url}/api/artifacts`)).json()).length;
  assert.match((await bring("a.html", "")).error, /empty/);
  assert.match((await bring("a.html", "  \n")).error, /empty/);
  assert.match((await bring("a.html", Buffer.from([0x50, 0x4b, 3, 4, 0, 0, 1, 2, 0, 0, 200, 0]))).error, /isn't text/);
  assert.match((await bring("a.py", "print(1)")).error, /a web page \.html/);
  assert.equal((await (await fetch(`${s.url}/api/artifacts`)).json()).length, before, "nothing left of what didn't come in");
  // asked again with the same id: the same render
  const one = await bring("a.html", "<title>A</title>", "&mid=made-up-id-1"), two = await bring("a.html", "<title>A</title>", "&mid=made-up-id-1");
  assert.equal(one.id, two.id);
});

test("on the hosted site a page says where it does come in, before it is sent; an agent brings one in at home", async (t) => {
  assert.match(whyNot({ name: "party.html", size: 9 }, { hosted: true }), /^a web page comes in only in OpenRender on your own computer\. Here, give your agent the file and ask it for a design or a dashboard made from it$/);
  assert.match(whyNot({ name: "app.jsx", size: 9 }, { hosted: true }), /^a React component comes in/);
  assert.equal(whyNot({ name: "party.html", size: 9 }), null);
  const s = await startServer(), dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-"));
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(dir, "party.html"), PAGE);
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_PUBLIC_URL: "", OPENRENDER_URL: s.url, OPENRENDER_DATA: s.dataDir, OPENRENDER_AGENT: "Test agent" }, stdio: ["pipe", "pipe", "ignore"] });
  t.after(() => p.kill());
  const said = new Promise((done) => { let buf = ""; p.stdout.on("data", (d) => { buf += d; const m = buf.split("\n").slice(0, -1).map((l) => JSON.parse(l)).find((x) => x.id === 2); if (m) done(m.result); }); });
  for (const m of [{ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } }, { method: "notifications/initialized" }, { id: 2, method: "tools/call", params: { name: "import_file", arguments: { path: path.join(dir, "party.html") } } }]) p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
  const r = await said;
  assert.ok(!r.isError, r.content[0].text);
  assert.match(r.content[0].text, /^Made the web page "Street party & quiz" \([\w-]+\) from the file as it stands[\s\S]*Tell the user: 2 files/);
  // sent to the site all the same (an older page): refused there, in words, and nothing made
  const w = hosted(t), ann = w.person("ann"), no = await ann.call("POST", "/api/artifacts/import?file=party.html", Buffer.from(PAGE));
  assert.equal(no.status, 400);
  assert.match(no.body.error, /^A web page comes in only in OpenRender on your own computer\. Here, give your agent the file/);
  assert.equal((await ann.call("GET", "/api/artifacts")).body.length, 0);
});
