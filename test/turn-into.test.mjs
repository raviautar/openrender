// Turn into: a deck of five slides (a title, a list, a table, a picture and a skipped one, with notes) made into a doc
// and into a design, each a new artifact beside the deck, which stays as it was.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";

let srv, T, deckId;
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4c30000000049454e44ae426082", "hex");

async function call(method, p, body, type = "application/json") {
  const res = await fetch(srv.url + p, { method, headers: body == null ? {} : { "content-type": type }, body: body == null ? undefined : type === "application/json" ? JSON.stringify(body) : body });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${p}: ${res.status} ${j?.error}`);
  return j;
}

before(async () => {
  srv = await startServer({ watch: false });
  T = makeTurnInto({ store: srv.app.store, docs: srv.app.docs });
  deckId = (await call("POST", "/api/artifacts", { type: "slides", title: "Training plan" })).id;
  await call("PUT", `/api/artifacts/${deckId}/files/assets/route.png`, PNG, "application/octet-stream");
  await call("POST", `/api/artifacts/${deckId}/deck/ops`, { ops: [
    { op: "slide.add", id: "s1", html: '<h1 class="t-display">Training plan</h1>\n<p class="t-lead">Twelve weeks to a marathon</p>\n<p class="t-caption" data-oa-placeholder="Caption"></p>' },
    { op: "slide.add", id: "s2", notes: "Say the long run is on Sunday.", html: '<h2 class="t-h2">Key points</h2>\n<ul><li>Long run on <b>Sunday</b></li><li>Easy swim on Monday</li></ul>\n<ol><li>Warm up</li><li>Cool down</li></ol>\n<p class="t-body">Rest when tired.</p>' },
    { op: "slide.add", id: "s3", html: '<h2 class="t-h2">Weekly load</h2>\n<table class="oa-table"><tbody><tr><th>Week</th><th>km</th></tr><tr><td>1</td><td>30</td></tr><tr><td>2</td><td>35</td></tr></tbody></table>' },
    { op: "slide.add", id: "s4", notes: "Point at the hill.\n\nThen the river.", html: '<h2 class="t-h2">The route</h2>\n<img src="../assets/route.png" alt="Route map" style="position: absolute; left: 100px; top: 200px; width: 400px; height: 300px">' },
    { op: "slide.add", id: "s5", skip: true, html: '<h2 class="t-h2">Spare slide</h2>\n<p>Not shown anywhere</p>' },
  ] });
});
after(async () => { await srv?.stop(); });

const deckState = () => {
  const d = srv.app.store.readDeck(deckId);
  return JSON.stringify({ rev: d.rev, hashes: d.hashes, files: srv.app.store.listFiles(deckId) });
};

test("turn into doc: a section per slide, lists, a table, a picture, notes quoted, the skipped slide at the end", () => {
  const before = deckState();
  const r = T.turnInto(deckId, "doc");
  assert.equal(r.type, "doc");
  assert.equal(r.title, "Training plan (doc)");
  assert.equal(r.url, `/a/${r.id}`);
  assert.notEqual(r.id, deckId);
  const md = srv.app.docs.readTab(r.id, null).markdown;
  const heads = md.split("\n").filter((l) => l.startsWith("## "));
  assert.deepEqual(heads, ["## Training plan", "## Key points", "## Weekly load", "## The route", "## Skipped slides"]);
  assert.match(md, /Twelve weeks to a marathon/);
  assert.doesNotMatch(md, /Caption/);
  assert.match(md, /- Long run on \*\*Sunday\*\*\n- Easy swim on Monday/);
  assert.match(md, /1\. Warm up\n2\. Cool down/);
  assert.match(md, /Rest when tired\./);
  assert.match(md, /\| Week \| km \|\n\| --- \| --- \|\n\| 1 \| 30 \|\n\| 2 \| 35 \|/);
  assert.match(md, /!\[Route map\]\(assets\/route\.png\)/);
  assert.deepEqual(fs.readFileSync(path.join(srv.app.store.rootOf(r.id), "assets", "route.png")), PNG);
  assert.match(md, /\*\*Notes\*\*\n\n> Say the long run is on Sunday\./);
  assert.match(md, /\*\*Notes\*\*\n\n> Point at the hill\.\n\n> Then the river\./);
  assert.match(md, /## Skipped slides\n\n### Spare slide\n\nNot shown anywhere/);
  assert.deepEqual(r.left, []);
  assert.deepEqual(srv.app.store.get(r.id).origin, { duplicatedFrom: deckId, title: "Training plan" });
  // In slide order: the list before the table before the picture.
  assert.ok(md.indexOf("Long run") < md.indexOf("| Week") && md.indexOf("| Week") < md.indexOf("![Route"));
  assert.equal(srv.app.docs.versions(r.id).length, 1);
  assert.equal(deckState(), before);
});

test("turn into design: an artboard per slide in rows at the deck's size, each a copy that stands alone", () => {
  const before = deckState();
  const r = T.turnInto(deckId, "design");
  assert.equal(r.type, "design");
  assert.equal(r.title, "Training plan (design)");
  const { canvas } = srv.app.store.readCanvas(r.id);
  const files = Object.keys(canvas.boards);
  assert.deepEqual(files, ["Slide-1.dc.html", "Slide-2.dc.html", "Slide-3.dc.html", "Slide-4.dc.html", "Slide-5.dc.html"]);
  const b = (n) => canvas.boards[`Slide-${n}.dc.html`];
  assert.deepEqual([b(1).w, b(1).h], [1920, 1080]);
  assert.deepEqual([b(1).x, b(1).y, b(2).x, b(4).x, b(5).x], [0, 0, 2000, 6000, 0]);
  // Their speaker notes are stickies under them, so the second row starts further down.
  const notes = Object.values(canvas.notes);
  assert.ok(notes.some((n) => /long run is on Sunday/.test(n.text)));
  assert.ok(notes.every((n) => n.y > 1080 && (n.y >= b(5).y || n.y < b(5).y - 120)) && b(5).y > 1200);
  assert.deepEqual(files.map((f) => canvas.boards[f].title), ["Slide 1: Training plan", "Slide 2: Key points", "Slide 3: Weekly load", "Slide 4: The route", "Slide 5 (skipped): Spare slide"]);
  const root = srv.app.store.rootOf(r.id);
  const read = (n) => fs.readFileSync(path.join(root, "project", `Slide-${n}.dc.html`), "utf8");
  const words = ["Twelve weeks to a marathon", "Easy swim on Monday", "<td>35</td>", "The route", "Not shown anywhere"];
  for (let n = 1; n <= 5; n++) {
    const html = read(n);
    assert.match(html, new RegExp(words[n - 1]));
    assert.match(html, /<style data-oa-theme>[\s\S]*\.t-display \{[\s\S]*--slide-bg: #ffffff;/);
    assert.doesNotMatch(html, /href="\.\/theme\.css"/);
    assert.match(html, /<script src="\.\/support\.js"><\/script>/);
    assert.match(html, /<body class="slide/);
  }
  assert.doesNotMatch(read(1), /data-oa-placeholder="Caption"/);
  assert.match(read(4), /<img src="\.\.\/assets\/route\.png" alt="Route map" style="position: absolute; left: 100px; top: 200px; width: 400px; height: 300px">/);
  assert.deepEqual(fs.readFileSync(path.join(root, "assets", "route.png")), PNG);
  assert.equal(deckState(), before);
});

test("turn a deck on a design system into a design: the boards hold the colours and the font its slides show", async () => {
  const sys = (await call("POST", "/api/artifacts", { type: "design-system", title: "Harbor" })).id;
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": JSON.stringify({
    color: { tokens: [{ name: "ink", value: "#7a1f1f" }, { name: "paper", value: "#ffe9c7" }, { name: "brand", value: "#ff5500" }] },
    type: { families: { sans: "\"Brand Sans\", sans-serif" } },
  }) } });
  const deck = (await call("POST", "/api/artifacts", { type: "slides", title: "Linked" })).id;
  await call("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.add", id: "s1", html: '<h1 class="t-display">Hi</h1>' }] });
  await call("PATCH", `/api/artifacts/${deck}`, { designSystem: sys });
  const { vars } = await call("GET", `/api/artifacts/${deck}/system`);
  const r = await call("POST", `/api/artifacts/${deck}/turn-into`, { to: "design" });
  assert.equal((await call("GET", `/api/artifacts/${r.id}/system`)).designSystem, sys);
  const html = fs.readFileSync(path.join(srv.app.store.rootOf(r.id), "project", "Slide-1.dc.html"), "utf8");
  const own = html.match(/:root \{[^}]*\}/g).at(-1);
  for (const [k, v] of Object.entries({ ink: "#7a1f1f", "slide-bg": "#ffe9c7", accent: "#ff5500", font: "\"Brand Sans\", sans-serif" })) {
    assert.equal(vars[k], v);
    assert.ok(own.includes(`--${k}: ${v};`), `--${k} in ${own}`);
  }
});

test("turn into doc: a drawing on a slide comes along as a picture, an embedded page is listed at the end", async () => {
  const id = (await call("POST", "/api/artifacts", { type: "slides", title: "Drawn" })).id;
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", html: '<h2 class="t-h2">Growth</h2>\n<svg viewBox="0 0 10 10" aria-label="A rising line"><path d="M0 9L9 0" stroke="var(--accent)"/></svg>\n<iframe src="https://example.com/map"></iframe>' }] });
  const r = T.turnInto(id, "doc");
  const md = srv.app.docs.readTab(r.id, null).markdown;
  assert.match(md, /!\[A rising line\]\(assets\/slide-1-drawing-1\.svg\)/);
  const svg = fs.readFileSync(path.join(srv.app.store.rootOf(r.id), "assets", "slide-1-drawing-1.svg"), "utf8");
  assert.match(svg, /^<svg xmlns=/);
  assert.doesNotMatch(svg, /var\(/, "the deck's colours are in the file");
  assert.equal(r.left.length, 1);
  assert.match(md, /### Not in this doc[\s\S]*An embedded page \(https\\?:\/\/example\.com\/map\) on slide 1/);
});

test("turn into: only what can be made, in words that say what can", async () => {
  const doc = (await call("POST", "/api/artifacts", { type: "doc" })).id;
  assert.throws(() => T.turnInto(doc, "design"), (e) => e.status === 400 && /A doc can be turned into slides, not a design/.test(e.message));
  assert.throws(() => T.turnInto(deckId, "sheet"), (e) => e.status === 400 && /Slides can be turned into a doc or a design, not a sheet/.test(e.message));
  const empty = (await call("POST", "/api/artifacts", { type: "slides" })).id;
  assert.throws(() => T.turnInto(empty, "doc"), (e) => e.status === 400 && /no slides/.test(e.message));
  assert.throws(() => T.turnInto("nope", "doc"), (e) => e.status === 404);
});

test("the same request again gives the same render, at the same moment or later, and a new one once the deck was changed", async () => {
  const ask = (mid, to = "doc") => call("POST", `/api/artifacts/${deckId}/turn-into`, { to, ...(mid ? { mid } : {}) });
  const [a, b] = await Promise.all([ask("turn-00001"), ask("turn-00001")]);
  assert.equal(a.id, b.id);
  assert.equal((await ask("turn-00001")).id, a.id);
  assert.notEqual((await ask("turn-00002")).id, a.id);
  assert.notEqual((await ask()).id, (await ask()).id);
  await new Promise((r) => setTimeout(r, 5));
  await call("POST", `/api/artifacts/${deckId}/deck/ops`, { ops: [{ op: "slide.update", slide: "s1", notes: "New words" }] });
  const c = await ask("turn-00001");
  assert.notEqual(c.id, a.id);
  assert.match(srv.app.docs.readTab(c.id, srv.app.docs.info(c.id).tabs[0].id).markdown, /New words/);
});
