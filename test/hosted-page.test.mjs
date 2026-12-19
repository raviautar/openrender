// The pages on a server that has no browser and sends no events, as the hosted site is: a doc's pictures drawn in the page
// for an export, a deck that reads itself again every few seconds, and a file too big to send.

import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until, sleep } from "./deck-page.mjs";
import { makeWindow } from "./fake-dom.mjs";

const { picturesFor, fetchExport, undrawnWords } = await import("../viewer/doc-send.js");
const DOC = "# A\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n```chart\ntype: bar\n\nQ, N\nQ1, 3\n```\n";
const draw = async (code) => (code.includes("bad") ? { error: { message: "no" } } : { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><text>${code.length}</text></svg>`, w: 10, h: 10 });

test("a doc's pictures to send: each once, charts for Word only, and what won't draw or fit is counted, not sent", async () => {
  const html = await picturesFor([DOC, DOC], { draw });
  assert.deepEqual([html.pictures.map((p) => p.code), html.missed], [["flowchart LR\n  A --> B"], 0]);
  const word = await picturesFor([DOC], { as: "png", draw, paint: async () => "QUJD" });
  assert.equal(word.pictures.length, 2);
  assert.ok(word.pictures.every((p) => p.png === "QUJD" && p.text && p.w > 0 && p.h > 0));
  assert.equal((await picturesFor(["```mermaid\nbad\n```\n"], { draw })).missed, 1);
  assert.deepEqual(await picturesFor(["Just words"], { draw }), { pictures: [], missed: 0 });
  const big = async (code) => ({ svg: `<svg>${"é".repeat(600000)}${code}</svg>`, w: 10, h: 10 });
  const r = await picturesFor([Array.from({ length: 3 }, (_, i) => `\`\`\`mermaid\nflowchart LR\n  A${i} --> B\n\`\`\``).join("\n\n")], { draw: big });
  assert.deepEqual([r.pictures.length, r.missed], [1, 2], "one request holds so much, counted in bytes");
  assert.equal(undrawnWords([]), null);
  assert.match(undrawnWords([{}, {}]), /2 diagrams couldn't be drawn/);
});

test("an export asks for the doc as saved and sends pictures only where the server has no browser", async (t) => {
  const real = globalThis.fetch, seen = [];
  t.after(() => { globalThis.fetch = real; });
  let info = {};
  globalThis.fetch = async (u, o = {}) => {
    seen.push([o.method || "GET", String(u)]);
    const j = u === "/api/info" ? info : /tabs\//.test(u) ? { markdown: "Only words" } : { tabs: [{ id: "t1" }, { id: "t2" }] };
    return { ok: true, status: 200, json: async () => j };
  };
  const urls = async (f, tab) => { seen.length = 0; await fetchExport("/d", f, tab); return seen.map((x) => x.join(" ")); };
  info = { browser: true };
  assert.deepEqual(await urls("html", "t1"), ["GET /api/info", "GET /d/export?format=html&tab=t1"]);
  info = { browser: true, hosted: true };
  assert.deepEqual(await urls("docx", null), ["GET /api/info", "GET /d", "GET /d/tabs/t1", "GET /d/tabs/t2", "GET /d/export?format=docx&here=1"]);
  assert.deepEqual(await urls("pdf", "t1"), ["GET /d/export?format=pdf&tab=t1"], "a PDF is drawn by the server");
});

test("a deck read again every few seconds loads nothing anew until something changed, and then only that slide", async (t) => {
  const S = await startServer({ watch: false, browser: null });
  t.after(() => S.stop());
  const post = (p, body) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then((r) => r.json());
  const a = await post("/api/artifacts", { type: "slides", title: "Deck" }), ops = (list) => post(`/api/artifacts/${a.id}/deck/ops`, { ops: list, as: "agent", name: "Claude" });
  await ops([{ op: "slide.add", id: "one", layout: "title" }, { op: "slide.add", id: "two", layout: "title" }]);
  const p = await openDeck(S.url, a.id);
  await until(() => p.slides.length >= 2, "the slides");
  await sleep(50);
  const frames = () => p.all("iframe").map((f) => f.src).filter((s) => /slide-/.test(s)).sort();
  const again = () => p.in(() => p.deck.refreshIfChanged());
  await again();
  const before = frames();
  assert.ok(before.length > 0);
  for (let i = 0; i < 3; i++) await again();
  assert.deepEqual(frames(), before, "nothing changed: no slide flashes");
  const shown = p.cur;
  const html = (words) => `<!doctype html><html><body><h1>${words}</h1></body></html>`;
  await ops([{ op: "slide.html", slide: shown.id, html: html("New words") }]);
  await again();
  await until(() => frames().join() !== before.join(), "the slide that changed, loaded again");
  const then = frames();
  await again();
  assert.deepEqual(frames(), then);
  await ops([{ op: "slide.add", id: "three", layout: "title" }]);
  await again();
  assert.ok(p.slides.some((s) => s.id === "three"), "a new slide is there");
  p.leave();
});

test("a file past what the hosted site takes is said before it is sent; elsewhere it goes", async (t) => {
  const was = { document: globalThis.document, fetch: globalThis.fetch, location: globalThis.location, setTimeout: globalThis.setTimeout };
  t.after(() => Object.assign(globalThis, was));
  globalThis.document = makeWindow().document;
  globalThis.location = { href: "" };
  globalThis.setTimeout = (fn, ms) => was.setTimeout(fn, ms).unref();      // a message's own time, not the test's
  const { importFile } = await import("../viewer/design-files.js"), sent = [];
  let hosted = true;
  globalThis.fetch = async (u, o) => { sent.push(String(u)); return { ok: true, status: 201, json: async () => (u === "/api/info" ? { hosted } : { url: "/a/n", skipped: [] }) }; };
  await importFile({ name: "deck.pptx", size: 9 << 20 });
  assert.deepEqual(sent, ["/api/info"]);
  assert.match(document.body.textContent, /up to 4 MB, and this one is 9 MB/);
  hosted = false;
  await importFile({ name: "deck.pptx", size: 9 << 20 });
  assert.match(sent.at(-1), /^\/api\/artifacts\/import\?file=deck\.pptx/);
  sent.length = 0;
  await importFile({ name: "deck.pptx", size: 1 << 20 });
  assert.equal(sent.length, 1, "a small one asks nothing");
});
