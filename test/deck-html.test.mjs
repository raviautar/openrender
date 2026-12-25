// A deck taken out as one web page (lib/design-out.mjs, viewer/standalone-deck.js): the slides shown, in order, with what
// they use inside, no notes and no skipped slides, and no browser needed to make it: on the hosted site too. An agent has it.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const send = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, headers: r.headers, text: await r.text() }; };
const good = (r) => { assert.ok(r.status < 300, `${r.status} ${r.text?.slice(0, 200)}`); return JSON.parse(r.text); };
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const slide = (body) => `<!doctype html>\n<html lang="en"><head><meta charset="utf-8">\n<link rel="stylesheet" href="./theme.css">\n<script src="./support.js"></script>\n</head>\n<body class="slide">${body}</body></html>`;
const OPS = [
  { op: "slide.add", id: "one", html: slide('<h1 class="t-title">Beans &amp; peas</h1>'), notes: "SECRET-NOTE say it slowly" },
  { op: "slide.add", id: "two", html: slide(`<h2 class="t-title">Prices</h2><img src="data:image/png;base64,${PNG}"><a href="#slide-one">Back</a><p data-oa-placeholder="A line"></p>`), transition: "push" },
  { op: "slide.add", id: "off", html: slide("<h1>SKIPPED-SLIDE</h1>"), skip: true },
];
// The deck's data as the file holds it, its marks put back
const inside = (html) => { const d = JSON.parse(/<script type="application\/json" id="deck">([\s\S]*?)<\/script>/.exec(html)[1]), mark = new RegExp(`or-${d.nonce}-(\\d+)\\.`, "g"), full = (t) => t.replace(mark, (m, i) => (typeof d.table[i] === "string" ? d.table[i] : full(d.table[i].t))); return { ...d, slides: d.slides.map((s) => ({ ...s, doc: full(s.doc) })) }; };

test("one file: the slides shown with what they use, no notes, nothing skipped, nothing from the network", async () => {
  const id = good(await send("POST", "/api/artifacts", { type: "slides", title: "Harvest <b>" })).id, at = `/api/artifacts/${id}`;
  const had = good(await send("GET", `${at}/deck`)).deck.slides.map((s) => ({ op: "slide.remove", slide: s.id }));
  if (had.length) good(await send("POST", `${at}/deck/ops`, { ops: had }));
  const none = await send("GET", `${at}/export?format=html`);
  assert.equal(none.status, 400);
  assert.match(none.text, /no slides to export/);
  good(await send("POST", `${at}/deck/ops`, { ops: OPS }));
  const r = await send("GET", `${at}/export?format=html`);
  assert.equal(r.status, 200, r.text.slice(0, 300));
  assert.match(r.headers.get("content-disposition"), /Harvest.*\.html/);
  assert.match(r.text, /<title>Harvest &lt;b&gt;<\/title>/);
  assert.doesNotMatch(r.text, /SECRET-NOTE|SKIPPED-SLIDE/);
  assert.match(r.text, /2 slides from OpenRender in one file/);
  const d = inside(r.text);
  assert.deepEqual(d.slides.map((s) => [s.id, s.title, s.transition]), [["one", "Beans & peas", undefined], ["two", "Prices", "push"]]);
  assert.deepEqual(d.left, []);
  for (const s of d.slides) {
    assert.match(s.doc, /\.t-display/, "the deck's theme is inside");
    assert.match(s.doc, /oa-present/, "empty places of a layout stay hidden");
    assert.doesNotMatch(s.doc.replace(/<script[\s\S]*?<\/script>/g, ""), /(?:src|href)="(?:\.|\/|https?:)/, "nothing it loads is outside");
  }
  assert.equal((await send("GET", `${at}/export?format=pdf`)).status, 501, "the others still need a browser");
});

test("an agent saves it, and the hosted site makes it without a browser", async () => {
  const client = { async call(method, p, body, o = {}) { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); if (!r.ok) throw new Error((await r.json()).error); if (o.file) return { body: Buffer.from(await r.arrayBuffer()), name: "deck.html", left: [], headers: r.headers }; return o.raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Claude" }), dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-deck-html-"));
  try {
    const id = good(await send("POST", "/api/artifacts", { type: "slides", title: "Harvest" })).id;
    good(await send("POST", `/api/artifacts/${id}/deck/ops`, { ops: OPS }));
    await T.call("export_artifact", { id, format: "html", path: `${dir}/` });
    const f = fs.readdirSync(dir).find((x) => x.endsWith(".html"));
    assert.match(fs.readFileSync(path.join(dir, f), "utf8"), /id="deck"/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("on the hosted site", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob");
  const made = await a.call("POST", "/api/artifacts", { type: "slides", title: "Harvest" }), id = made.body.id;
  const ops = await a.call("POST", `/api/artifacts/${id}/deck/ops`, { ops: OPS });
  assert.ok(ops.status < 300, JSON.stringify(ops.body).slice(0, 200));
  const r = await a.call("GET", `/api/artifacts/${id}/export?format=html`, null, w.newHost());
  assert.equal(r.status, 200, String(r.body).slice(0, 300));
  assert.ok(inside(String(r.body)).slides.some((s) => s.title === "Beans & peas"));
  assert.doesNotMatch(String(r.body), /SECRET-NOTE|SKIPPED-SLIDE/);
  assert.ok([401, 404].includes((await b.call("GET", `/api/artifacts/${id}/export?format=html`)).status));
});
