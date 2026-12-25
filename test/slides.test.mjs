// Slides: the deck ops (each op, all or none, undo), the layouts and text styles, the PowerPoint writer, the deck
// API (ops, the 409 base check, events) and the export routes (501 without a browser; real files with one).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import { startServer, collectEvents } from "./helpers.mjs";
import { applyDeckOps, undoOf, normalizeDeck, emptyDeck, sectionRuns, DECK_OPS } from "../viewer/deck-ops.js";
import * as L from "../viewer/slide-layouts.js";
import { textHash } from "../viewer/board-source.js";
import { pptx, colorOf, basicFont, imageSize, EMU } from "../lib/pptx.mjs";
import { readPptx } from "../lib/pptx-read.mjs";
import { zip, unzip, crc32 } from "../lib/zip.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

// ---------- deck ops

let n = 0;
const ids = () => `id${++n}`;
const apply = (deck, ops, files = {}) => applyDeckOps(deck, ops, { read: (f) => files[f] ?? null, makeId: ids });

test("every op is known, and an empty or unknown list is refused", () => {
  assert.deepEqual(DECK_OPS, ["slide.add", "slide.update", "slide.html", "slide.layout", "slide.remove", "slide.move", "section.add", "section.update", "section.remove", "sections.set", "deck.update", "deck.theme"]);
  assert.throws(() => apply(emptyDeck(), []), /one or more/);
  assert.throws(() => apply(emptyDeck(), [{ op: "slide.fly" }]), /op 1 \(slide.fly\): unknown op/);
});

test("an update's fields may sit in a set; a deck.update that says nothing is refused, not called done", () => {
  const { deck } = apply(emptyDeck(), [{ op: "slide.add", id: "a", layout: "title", text: { title: "Hello" } }]);
  const r = apply(deck, [{ op: "slide.update", id: "a", set: { notes: "Say hello" } }], { [deck.slides[0].file]: "<p>x</p>" });
  assert.equal(r.deck.slides[0].notes, "Say hello", "and the slide may be named as id, as slide.add names it");
  assert.throws(() => apply(deck, [{ op: "deck.update", title: "New" }]), /size or background/);
});

test("slide.add: from a layout, from html, placed after, before and at an index; ids and files are unique", () => {
  const r = apply(emptyDeck(), [
    { op: "slide.add", id: "a", layout: "title", text: { title: "Hello" } },
    { op: "slide.add", id: "b", html: "<p>Body only</p>" },
    { op: "slide.add", id: "c", after: "a" },
    { op: "slide.add", id: "d", before: "a", notes: "first", transition: "fade", skip: true },
    { op: "slide.add", id: "e", index: 1 },
  ]);
  assert.deepEqual(r.deck.slides.map((s) => s.id), ["d", "e", "a", "c", "b"]);
  const a = r.deck.slides.find((s) => s.id === "a");
  assert.equal(a.layout, "title");
  assert.equal(a.file, "slide-a.html");
  assert.match(r.files.write.get("slide-a.html"), /<h1 class="t-display"[^>]*>Hello<\/h1>/);
  assert.equal(r.deck.slides.find((s) => s.id === "c").layout, "blank");
  assert.equal(r.deck.slides.find((s) => s.id === "b").layout, undefined);
  const b = r.files.write.get("slide-b.html");
  assert.match(b, /<script src="\.\/support\.js"><\/script>/);
  assert.match(b, /<link rel="stylesheet" href="\.\/theme\.css">/);
  assert.match(b, /<p>Body only<\/p>/);
  const d = r.deck.slides[0];
  assert.deepEqual([d.notes, d.transition, d.skip], ["first", "fade", true]);
  assert.deepEqual(r.results.map((x) => x.id), ["a", "b", "c", "d", "e"]);
  assert.throws(() => apply(r.deck, [{ op: "slide.add", id: "a" }]), /there is a slide a already/);
  assert.throws(() => apply(r.deck, [{ op: "slide.add", layout: "nope" }]), /no layout "nope"/);
  assert.throws(() => apply(r.deck, [{ op: "slide.add", after: "zz" }]), /no slide "zz" to go after/);
  assert.throws(() => apply(r.deck, [{ op: "slide.add", file: "../x.html" }]), /a slide file/);
  const auto = apply(r.deck, [{ op: "slide.add" }]);
  assert.match(auto.results[0].id, /^id\d+$/);
});

test("slide.update, slide.html, slide.move and slide.remove", () => {
  const start = apply(emptyDeck(), [{ op: "slide.add", id: "a" }, { op: "slide.add", id: "b" }, { op: "slide.add", id: "c" }]).deck;
  let r = apply(start, [{ op: "slide.update", slide: "b", notes: "say it", transition: "push", skip: true, layout: "Bullets" }]);
  const b = r.deck.slides[1];
  assert.deepEqual([b.notes, b.transition, b.skip, b.layout], ["say it", "push", true, "bullets"]);
  r = apply(r.deck, [{ op: "slide.update", slide: "slide-b.html", transition: "none", skip: false, layout: null }]);
  assert.equal(r.deck.slides[1].transition, undefined);
  assert.equal(r.deck.slides[1].skip, undefined);
  assert.equal(r.deck.slides[1].layout, undefined);
  assert.throws(() => apply(r.deck, [{ op: "slide.update", slide: "b", transition: "spin" }]), /transition is one of/);
  assert.throws(() => apply(r.deck, [{ op: "slide.update", slide: "b", section: "nope" }]), /no section/);
  assert.throws(() => apply(r.deck, [{ op: "slide.update", slide: "b", notes: 5 }]), /notes are text/);

  r = apply(start, [{ op: "slide.html", slide: "a", html: "<!doctype html><html><head></head><body><h2>Own</h2></body></html>" }]);
  assert.match(r.files.write.get("slide-a.html"), /support\.js[\s\S]*<h2>Own<\/h2>/);

  r = apply(start, [{ op: "slide.move", slide: "a", after: "c" }]);
  assert.deepEqual(r.deck.slides.map((s) => s.id), ["b", "c", "a"]);
  r = apply(r.deck, [{ op: "slide.move", slide: "a", index: 0 }, { op: "slide.move", slide: "c", before: "b" }]);
  assert.deepEqual(r.deck.slides.map((s) => s.id), ["a", "c", "b"]);

  r = apply(start, [{ op: "slide.remove", slide: "b" }]);
  assert.deepEqual(r.deck.slides.map((s) => s.id), ["a", "c"]);
  assert.deepEqual(r.files.remove, ["slide-b.html"]);
  // Added and removed in one list: nothing is written, nothing is left.
  r = apply(start, [{ op: "slide.add", id: "x" }, { op: "slide.remove", slide: "x" }]);
  assert.equal(r.files.write.has("slide-x.html"), false);
  assert.throws(() => apply(start, [{ op: "slide.remove", slide: "zz" }]), /no slide "zz"/);
});

test("sections: add with slides, rename, remove, set; runs for the grid", () => {
  const start = apply(emptyDeck(), ["a", "b", "c", "d"].map((id) => ({ op: "slide.add", id }))).deck;
  let r = apply(start, [{ op: "section.add", id: "s2", name: "  Later  ", slides: ["c", "d"] }, { op: "section.add", id: "s1", name: "Start", slides: ["a"] }]);
  assert.deepEqual(r.deck.sections, [{ id: "s1", name: "Start" }, { id: "s2", name: "Later" }]);
  assert.deepEqual(sectionRuns(r.deck).map((x) => [x.section?.id ?? null, x.slides.map((s) => s.id)]), [["s1", ["a"]], [null, ["b"]], ["s2", ["c", "d"]]]);
  r = apply(r.deck, [{ op: "section.update", id: "s2", name: "Next" }]);
  assert.equal(r.deck.sections[1].name, "Next");
  r = apply(r.deck, [{ op: "section.remove", id: "s1" }]);
  assert.deepEqual(r.deck.sections.map((s) => s.id), ["s2"]);
  assert.equal(r.deck.slides[0].section, undefined);
  r = apply(r.deck, [{ op: "sections.set", sections: [{ id: "z", name: "Z" }], assign: { a: "z", c: null } }]);
  assert.deepEqual(r.deck.slides.map((s) => s.section ?? null), ["z", null, null, null]);
  assert.throws(() => apply(r.deck, [{ op: "section.add", id: "z" }]), /there is a section z already/);
});

test("deck.update: size rescales slides placed by position; background is a colour", () => {
  const start = apply(emptyDeck(), [{ op: "slide.add", id: "a", html: '<div style="position: absolute; left: 960px; top: 540px; width: 480px; height: 270px"></div>' }]);
  const files = Object.fromEntries(start.files.write);
  const r = apply(start.deck, [{ op: "deck.update", size: "4:3", background: "#fafaf7" }], files);
  assert.equal(r.deck.size, "4:3");
  assert.equal(r.deck.background, "#fafaf7");
  assert.match(r.files.write.get("slide-a.html"), /left: 720px; top: 540px; width: 360px; height: 270px/);
  assert.throws(() => apply(start.deck, [{ op: "deck.update", size: "21:9" }]), /size is 16:9 or 4:3/);
  assert.throws(() => apply(start.deck, [{ op: "deck.update", background: "red; color: blue" }]), /background is a CSS colour/);
});

test("all or none: a bad op leaves the deck as it was, and names the op", () => {
  const start = apply(emptyDeck(), [{ op: "slide.add", id: "a" }]).deck;
  const copy = JSON.stringify(start);
  assert.throws(() => apply(start, [{ op: "slide.add", id: "b" }, { op: "slide.move", slide: "nope" }]), /op 2 \(slide.move\)/);
  assert.equal(JSON.stringify(start), copy);
});

test("undo: true gives the ops that take back adds, updates, html, moves, removes, sections and the deck", () => {
  let files = {};
  const first = apply(emptyDeck(), [{ op: "slide.add", id: "a", layout: "title" }, { op: "slide.add", id: "b", notes: "keep me", transition: "fade" }]);
  files = Object.fromEntries(first.files.write);
  const deck = first.deck;
  const ops = [
    { op: "slide.update", slide: "a", notes: "new", skip: true },
    { op: "slide.html", slide: "a", html: "<p>changed</p>" },
    { op: "slide.move", slide: "b", index: 0 },
    { op: "section.add", id: "s", name: "S", slides: ["a"] },
    { op: "slide.remove", slide: "b" },
    { op: "slide.add", id: "c" },
    { op: "deck.update", background: "#000000" },
  ].map((op) => ({ ...op, undo: true }));
  const done = apply(deck, ops, files);
  const inverse = undoOf(done.results);
  const after = { ...files, ...Object.fromEntries(done.files.write) };
  for (const f of done.files.remove) delete after[f];
  const back = applyDeckOps(done.deck, inverse, { read: (f) => after[f] ?? null });
  assert.deepEqual(normalizeDeck(back.deck), normalizeDeck(deck));
  assert.equal(back.files.write.get("slide-a.html"), files["slide-a.html"]);
  assert.equal(back.files.write.get("slide-b.html"), files["slide-b.html"]);
  assert.deepEqual(back.files.remove, ["slide-c.html"]);
});

test("normalizeDeck fills defaults and drops slides without a usable file", () => {
  const d = normalizeDeck({ size: "3:2", slides: [{ id: "a", file: "a.html" }, { id: "b", file: "../b.html" }, { id: "a", file: "c.html" }, 5], sections: [{ id: "bad id!" }] });
  assert.equal(d.size, "16:9");
  assert.equal(d.background, "#ffffff");
  assert.deepEqual(d.sections, []);
  assert.equal(d.slides.length, 2);
  assert.notEqual(d.slides[0].id, d.slides[1].id);
});

// ---------- layouts and text styles

test("layouts: ten of them, each a slide with the theme, the shim and its placeholders", () => {
  assert.deepEqual(L.LAYOUT_IDS, ["blank", "title", "section", "title-body", "bullets", "two-columns", "table", "numbers", "quote", "image-caption", "closing"]);
  for (const id of L.LAYOUT_IDS) {
    const html = L.layoutHtml(id);
    assert.match(html, /<script src="\.\/support\.js"><\/script>/, id);
    assert.match(html, /<link rel="stylesheet" href="\.\/theme\.css">/, id);
    assert.equal(L.bodyClass(html), id === "blank" ? "slide layout-blank" : `slide layout-${id}`, id);
    assert.equal(L.untouched(html, id), true, id);
  }
  assert.equal(L.layoutOf("Two columns").id, "two-columns");
  assert.deepEqual(L.layoutKeys(L.layoutOf("two-columns")).map((k) => k.key), ["title", "left_title", "left", "right_title", "right"]);
});

test("layoutHtml fills placeholders; slideParts reads words in order; a filled slide is not untouched", () => {
  const h = L.layoutHtml("bullets", { title: "Why", points: ["One <b>", "Two"] });
  assert.deepEqual(L.slideParts(h).map((p) => p.words), ["Why", "One <b>", "Two"]);
  assert.match(h, /One &lt;b&gt;/);
  assert.equal(L.untouched(h, "bullets"), false);
  const t = L.layoutHtml("table", { title: "Numbers", table: [["a", "b"], ["1", "2"]] });
  assert.match(t, /<tr><th>a<\/th><th>b<\/th><\/tr>\s*<tr><td>1<\/td><td>2<\/td><\/tr>/);
  const empty = L.slideParts(L.layoutHtml("quote"));
  assert.ok(empty.every((p) => p.placeholder && !p.words));
});

test("text styles map to classes, and a class is swapped for another", () => {
  assert.deepEqual(L.TEXT_STYLES.map((s) => s.id), ["display", "h1", "h2", "h3", "lead", "eyebrow", "body", "caption"]);
  assert.equal(L.styleOfClass("t-h2 big").id, "h2");
  assert.equal(L.styleOfClass("big"), null);
  assert.equal(L.withStyleClass("x t-body", "h1"), "t-h1 x");
  assert.deepEqual(L.sizeOf("4:3"), { w: 1440, h: 1080, name: "Standard" });
  assert.match(L.themeCss(), /Public Sans/);
});

test("slideFromHtml keeps a whole file and wraps a fragment; rescaleSlide moves placed things", () => {
  const whole = L.slideFromHtml("<!doctype html><html><head><title>x</title></head><body><p>hi</p></body></html>");
  assert.match(whole, /<script src="\.\/support\.js"><\/script>\n<\/head>/);
  assert.match(whole, /<title>x<\/title>/);
  const frag = L.slideFromHtml("<p>hi</p>");
  assert.match(frag, /<body class="slide">[\s\S]*<p>hi<\/p>/);
  const moved = L.rescaleSlide('<body><div style="position: absolute; left: 1920px; top: 100px; width: 960px"></div></body>', "16:9", "4:3");
  assert.match(moved, /left: 1440px; top: 100px; width: 720px/);
});

// ---------- the PowerPoint writer

function png(w, h) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("the zip writer and reader round-trip, stored and deflated", () => {
  const files = [{ name: "a.txt", data: "hello" }, { name: "b/c.xml", data: Buffer.from("<x/>".repeat(100)) }];
  for (const deflate of [false, true]) {
    const out = unzip(zip(files, new Date(2026, 0, 1), { deflate }));
    assert.equal(out["a.txt"].toString(), "hello");
    assert.equal(out["b/c.xml"].toString(), "<x/>".repeat(100));
  }
});

test("pptx: parts, sizes, text, shapes, a picture, a table, notes and transitions", () => {
  assert.deepEqual(colorOf("rgb(61, 109, 242)"), { hex: "3D6DF2", alpha: 1 });
  assert.equal(colorOf("transparent"), null);
  assert.equal(basicFont("Public Sans"), "Arial");
  assert.equal(basicFont("ui-monospace, Menlo"), "Courier New");
  assert.deepEqual(imageSize(png(4, 3)), { w: 4, h: 3 });
  const buf = pptx({
    title: "Test & deck", w: 1920, h: 1080, fonts: "current", when: new Date(2026, 0, 1),
    slides: [
      { bg: "#ffffff", notes: "Say <this>", transition: "fade", items: [
        { kind: "text", x: 128, y: 104, w: 800, h: 80, size: 64, align: "left", paras: [{ runs: [{ text: "Hello & welcome", font: "Public Sans", size: 64, bold: true, color: "rgb(20, 26, 46)" }] }] },
        { kind: "text", x: 128, y: 300, w: 800, h: 40, size: 32, bullet: "disc", paras: [{ runs: [{ text: "A point", font: "Public Sans", size: 32 }] }] },
        { kind: "shape", geom: "ellipse", x: 1500, y: 700, w: 200, h: 200, fill: "#3d6df2" },
        { kind: "shape", geom: "arrow", x: 100, y: 900, w: 400, h: 4, fill: "#141a2e" },
        { kind: "pic", x: 1000, y: 100, w: 400, h: 300, fit: "cover", data: png(8, 2) },
        { kind: "table", x: 128, y: 500, w: 600, h: 120, rows: [
          { h: 60, cells: [{ w: 300, paras: [{ runs: [{ text: "Region", size: 32, bold: true }] }] }, { w: 300, paras: [{ runs: [{ text: "Q3", size: 32 }] }] }] },
          { h: 60, cells: [{ w: 600, span: 2, paras: [{ runs: [{ text: "All", size: 32 }] }] }] },
        ] },
      ] },
      { picture: png(16, 9), notes: "", transition: "magic" },
    ],
  });
  const parts = unzip(buf);
  for (const p of ["[Content_Types].xml", "_rels/.rels", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "ppt/slideMasters/slideMaster1.xml",
    "ppt/slideLayouts/slideLayout1.xml", "ppt/theme/theme1.xml", "ppt/notesMasters/notesMaster1.xml", "ppt/slides/slide1.xml", "ppt/slides/slide2.xml",
    "ppt/notesSlides/notesSlide1.xml", "ppt/media/image1.png", "ppt/media/image2.png", "docProps/core.xml", "docProps/app.xml"]) assert.ok(parts[p], p);
  const pres = parts["ppt/presentation.xml"].toString();
  assert.match(pres, new RegExp(`<p:sldSz cx="${1920 * EMU}" cy="${1080 * EMU}"/>`));
  assert.equal((pres.match(/<p:sldId /g) || []).length, 2);
  const s1 = parts["ppt/slides/slide1.xml"].toString();
  assert.match(s1, /<a:t>Hello &amp; welcome<\/a:t>/);
  assert.match(s1, /sz="3200" b="1"/);
  assert.match(s1, /<a:latin typeface="Public Sans"\/>/);
  assert.match(s1, /<a:buChar char="•"\/>/);
  assert.match(s1, /<a:prstGeom prst="ellipse">/);
  assert.match(s1, /<p:cxnSp>[\s\S]*<a:tailEnd type="triangle"/);
  assert.match(s1, /<p:pic>[\s\S]*r:embed="rId3"[\s\S]*<a:srcRect /);
  assert.match(s1, /<a:tbl>[\s\S]*<a:t>Region<\/a:t>[\s\S]*gridSpan="2"/);
  assert.match(s1, /<p:transition spd="med"><p:fade\/><\/p:transition>/);
  assert.match(parts["ppt/slides/slide2.xml"].toString(), /<p:pic>/);
  assert.match(parts["ppt/notesSlides/notesSlide1.xml"].toString(), /<a:t>Say &lt;this&gt;<\/a:t>/);
  assert.match(parts["ppt/notesSlides/notesSlide1.xml"].toString(), /type="body" idx="3"/);
  assert.match(parts["[Content_Types].xml"].toString(), /Extension="png"/);
  assert.match(parts["docProps/core.xml"].toString(), /<dc:title>Test &amp; deck<\/dc:title>/);
  for (const [name, data] of Object.entries(parts)) if (/\.xml$|\.rels$/.test(name)) assert.match(data.toString(), /^<\?xml version="1.0"/, name);
  // Basic fonts swap every face for one every computer has.
  const basic = unzip(pptx({ slides: [{ items: [{ kind: "text", x: 0, y: 0, w: 100, h: 40, paras: [{ runs: [{ text: "x", font: "Public Sans" }] }] }] }], fonts: "basic" }));
  assert.match(basic["ppt/slides/slide1.xml"].toString(), /typeface="Arial"/);
  assert.doesNotMatch(basic["ppt/slides/slide1.xml"].toString(), /Public Sans/);
});

// ---------- the deck API and the export routes

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch {}
  return { status: r.status, json: j, text: t, headers: r.headers };
};

test("a new deck: deck.json, theme.css, an empty slide list; ops write files and send an event", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "slides" })).json;
  assert.equal(a.type, "slides");
  assert.equal(a.title, "Untitled presentation");
  const d = (await call("GET", `/api/artifacts/${a.id}/deck`)).json;
  assert.deepEqual([d.deck.slides, d.w, d.h], [[], 1920, 1080]);
  assert.match((await call("GET", `/a/${a.id}/files/project/theme.css`)).text, /--slide-bg|Public Sans/);
  const sub = await collectEvents(S.url, (ev) => ev.some((e) => e.type === "changed" && e.id === a.id), 3000);
  await new Promise((r) => setTimeout(r, 100));
  const r = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Hi" } }], client: "me" });
  assert.equal(r.status, 200);
  assert.ok(r.json.files.includes("project/slide-one.html"), JSON.stringify(r.json.files));
  const ev = (await sub.events).find((e) => e.type === "changed" && e.id === a.id);
  assert.equal(ev.client, "me");
  assert.ok(ev.files.includes("project/slide-one.html"));
  const html = (await call("GET", `/a/${a.id}/files/project/slide-one.html`)).text;
  assert.match(html, />Hi</);
  const deck = (await call("GET", `/api/artifacts/${a.id}/deck`)).json;
  assert.equal(deck.hashes["slide-one.html"], textHash(html));
});

test("the deck API: all or none (400), the base check (409), removes delete the file", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "slides", title: "API" })).json;
  await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "a" }, { op: "slide.add", id: "b" }] });
  const bad = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "c" }, { op: "slide.move", slide: "nope" }] });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /op 2 \(slide.move\)/);
  assert.deepEqual((await call("GET", `/api/artifacts/${a.id}/deck`)).json.deck.slides.map((s) => s.id), ["a", "b"]);
  const text = (await call("GET", `/a/${a.id}/files/project/slide-a.html`)).text;
  const ok = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.html", slide: "a", html: text.replace("</body>", "<p>one</p></body>"), base: textHash(text) }] });
  assert.equal(ok.status, 200);
  const stale = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.html", slide: "a", html: text, base: textHash(text) }] });
  assert.equal(stale.status, 409);
  assert.match(stale.json.error, /changed since it was read/);
  await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.remove", slide: "b" }] });
  assert.equal((await call("GET", `/a/${a.id}/files/project/slide-b.html`)).status, 404);
  const notDeck = (await call("POST", "/api/artifacts", { type: "doc" })).json;
  assert.ok((await call("POST", `/api/artifacts/${notDeck.id}/deck/ops`, { ops: [{ op: "slide.add" }] })).status >= 400);
  const thumb = await call("PATCH", `/api/artifacts/${a.id}`, { thumbnail: "a" });
  assert.equal(thumb.status, 200);
});

test("exports need a browser: 501 without one, and a bad format is refused", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "slides" })).json;
  await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", layout: "title" }] });
  for (const f of ["pdf", "png", "zip", "pptx"]) assert.equal((await call("GET", `/api/artifacts/${a.id}/export?format=${f}`)).status, 501, f);
});

const browser = findBrowser();
// How many different byte values a picture's pixels take: a handful when it is blank, many once there are letters.
const tones = (buf) => {
  const parts = [];
  for (let i = 8; i < buf.length;) { const n = buf.readUInt32BE(i); if (buf.toString("latin1", i + 4, i + 8) === "IDAT") parts.push(buf.subarray(i + 8, i + 8 + n)); i += 12 + n; }
  return new Set(zlib.inflateSync(Buffer.concat(parts))).size;
};

// Once as it is, once held in by lib/egress.mjs (as on the hosted site, or with an access token set).
for (const token of [null, "a-token-for-the-export-test"]) test(`exports with a browser${token ? ", held in" : ""}: PDF, PNG, zip and the three PowerPoint kinds`, { skip: browser ? false : "no Chrome or Chromium here", timeout: 120000 }, async () => {
  const B = await startServer({ watch: false, browser, env: { ...process.env, OPENRENDER_ACCESS_TOKEN: token || "" } });
  const fetch = (u, o = {}) => globalThis.fetch(u, { ...o, headers: { ...o.headers, ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  let knocks = 0;
  const other = http.createServer((q, r) => { knocks++; r.end("no"); });
  await new Promise((r) => other.listen(0, "127.0.0.1", r));
  const said = [], error = console.error;
  console.error = (...a) => { said.push(a.join(" ")); error(...a); };
  try {
    const post = (p, body) => fetch(B.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const a = await post("/api/artifacts", { type: "slides", title: "Export deck" });
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "one", layout: "title", text: { title: "Hello", subtitle: "World" }, notes: "Notes one" },
      { op: "slide.add", id: "two", layout: "bullets", text: { title: "Points", points: ["A", "B"] }, transition: "fade" },
      { op: "slide.add", id: "hide", layout: "title", text: { title: "Skipped" }, skip: true },
    ] });
    // Another server on this computer, named by a slide (it isn't one of the exported ones below).
    {
      const k = `http://127.0.0.1:${other.address().port}`;
      await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "knock", skip: true, html: `<h1>Knock</h1><img src="${k}/img"><iframe src="${k}/frame"></iframe><script>fetch("${k}/fetch",{mode:"no-cors"}).catch(()=>{});try{new WebSocket("${k.replace("http", "ws")}/ws")}catch{}</script>` }] });
      const r = await fetch(`${B.url}/api/artifacts/${a.id}/export?format=png&slide=knock`);
      assert.equal(r.status, 200);
      assert.ok(tones(Buffer.from(await r.arrayBuffer())) > 20, "its own words show");
      if (token) assert.equal(knocks, 0, "and nothing of it reached the other server");
      else assert.ok(knocks > 0, "not held in, it does: the check above means something");
    }
    const get = async (q) => {
      const r = await fetch(`${B.url}/api/artifacts/${a.id}/export?${q}`);
      assert.equal(r.status, 200, q);
      return { buf: Buffer.from(await r.arrayBuffer()), cd: r.headers.get("content-disposition") };
    };
    const pdf = await get("format=pdf");
    assert.equal(pdf.buf.subarray(0, 4).toString(), "%PDF");
    assert.equal((pdf.buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length, 2);
    // The slides are sandboxed frames: their words are printed all the same (a blank page has no font in it).
    assert.match(pdf.buf.toString("latin1"), /\/Type\s*\/Font\b/);
    assert.match(pdf.cd, /Export deck\.pdf/);
    const one = await get("format=png&slide=two");
    assert.deepEqual(imageSize(one.buf), { w: 1920, h: 1080 });
    assert.ok(tones(one.buf) > 20, "the slide shows in its picture");
    const all = unzip((await get("format=zip")).buf);
    assert.equal(Object.keys(all).length, 2);
    for (const fonts of ["current", "basic", "pictures"]) {
      const parts = unzip((await get(`format=pptx&fonts=${fonts}`)).buf);
      // the two skipped slides go too, hidden (PowerPoint's own), so the deck comes back the same
      assert.ok(parts["ppt/slides/slide4.xml"] && !parts["ppt/slides/slide5.xml"], fonts);
      assert.doesNotMatch(parts["ppt/slides/slide2.xml"].toString(), /<p:sld [^>]*show="0"/, fonts);
      assert.match(parts["ppt/slides/slide3.xml"].toString(), /<p:sld [^>]*show="0"/, fonts);
      const s1 = parts["ppt/slides/slide1.xml"].toString();
      if (fonts === "pictures") assert.match(s1, /<p:pic>/);
      else {
        assert.match(s1, /<a:t>Hello<\/a:t>/, fonts);
        assert.match(s1, fonts === "basic" ? /typeface="Arial"/ : /typeface="Public Sans"/, fonts);
        assert.match(parts["ppt/slides/slide2.xml"].toString(), /<a:t>A<\/a:t>[\s\S]*<a:t>B<\/a:t>/);
      }
      assert.match(parts["ppt/notesSlides/notesSlide1.xml"].toString(), /Notes one/);
    }
    // the skipped slide that knocks now goes to PowerPoint too, hidden: held in, still nothing reaches the other server
    if (token) assert.equal(knocks, 0, "PowerPoint export held in too");
    assert.deepEqual(said.filter((l) => /export failed/.test(l)), [], "a browser stopped once it has answered is no failure");
  } finally { console.error = error; other.close(); await B.stop(); }
});

test("a dark background takes light text; a light one changes nothing", () => {
  assert.equal(L.isDarkColour("#0f1b3d"), true);
  assert.equal(L.isDarkColour("#000"), true);
  assert.equal(L.isDarkColour("rgb(20, 20, 30)"), true);
  assert.equal(L.isDarkColour("#ffffff"), false);
  assert.equal(L.isDarkColour("#f2c94c"), false);
  assert.equal(L.isDarkColour("not a colour"), false);
  assert.deepEqual(L.groundVars("#ffffff"), {});
  const v = L.groundVars("#0f1b3d");
  assert.ok(!L.isDarkColour(v.ink) && !L.isDarkColour(v["ink-2"]) && !L.isDarkColour(v.accent));
  assert.equal(L.isDarkColour("navy"), true);
  assert.equal(L.isDarkColour("hsl(220, 60%, 15%)"), true);
  assert.equal(L.isDarkColour("rgba(0, 0, 0, 0)"), false);
  // a colour the deck chose itself stays
  const own = L.groundVars("#0f1b3d", L.themeCss().replace("--accent: #3d6df2", "--accent: #ff5500"));
  assert.equal(own.accent, undefined);
  assert.ok(own.ink);
});

test("an untitled deck takes its first slide's heading as its name; a name given by hand stays", async () => {
  const a = (await call("POST", "/api/artifacts", { type: "slides" })).json;
  assert.equal(a.title, "Untitled presentation");
  await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "t", layout: "title" }] });
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).json.title, "Untitled presentation");
  const named = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "u", layout: "title", text: { title: "Acme Seed & Series A" }, before: "t" }] });
  assert.equal(named.json.title, "Acme Seed & Series A", "the page that wrote it is told in the answer: the hosted site sends it no event");
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).json.title, "Acme Seed & Series A");
  const b = (await call("POST", "/api/artifacts", { type: "slides", title: "Board pack" })).json;
  await call("POST", `/api/artifacts/${b.id}/deck/ops`, { ops: [{ op: "slide.add", id: "t", layout: "title", text: { title: "Q4" } }] });
  assert.equal((await call("GET", `/api/artifacts/${b.id}`)).json.title, "Board pack");
});

test("pptx: a deck's master and layout shapes go out once, in the master and a layout, not on every slide", () => {
  const band = { kind: "shape", geom: "rect", fill: "rgb(20, 130, 140)", line: null, radius: 0, x: 0, y: 0, w: 1920, h: 36, master: "master-1" };
  const logo = { kind: "pic", data: png(8, 8), x: 1800, y: 960, w: 84, h: 84, master: "master-1" };
  const strip = { kind: "shape", geom: "rect", fill: "rgb(200, 0, 0)", line: null, radius: 0, x: 0, y: 1040, w: 1920, h: 40, master: "layout-4" };
  const words = (t, y = 100) => ({ kind: "text", x: 100, y, w: 800, h: 80, size: 64, paras: [{ runs: [{ text: t, font: "Arial", size: 64 }] }] });
  const buf = pptx({ slides: [
    { items: [{ ...band }, { ...logo }, words("One")] },
    { items: [{ ...band }, { ...logo }, { ...strip }, words("Two")] },
    { items: [words("Title, no master shapes")] },
    { items: [{ ...band }, { ...logo, x: 100, y: 500 }, words("Its logo moved")] },
  ] }), parts = unzip(buf);
  const t = (n) => parts[n].toString();
  // the master has the band and the logo, once
  // (its own shapes: not the title and body placeholders every master and layout has)
  const own = (xml) => (xml.match(/<p:(sp|pic)>.*?<\/p:\1>/gs) || []).filter((sp) => !/<p:ph /.test(sp)).length;
  assert.equal(own(t("ppt/slideMasters/slideMaster1.xml")), 2);
  assert.match(t("ppt/slideMasters/_rels/slideMaster1.xml.rels"), /Target="\.\.\/media\/image1\.png"/);
  // a layout per way of showing them: the master's alone, with the red strip, and none
  const layoutOf = (n) => /slideLayout(\d+)\.xml/.exec(t(`ppt/slides/_rels/slide${n}.xml.rels`))[1];
  assert.deepEqual([1, 2, 3, 4].map(layoutOf), ["1", "2", "3", "1"]);
  assert.equal(own(t("ppt/slideLayouts/slideLayout2.xml")), 1, "the strip in its layout");
  assert.match(t("ppt/slideLayouts/slideLayout3.xml"), /showMasterSp="0"/, "the slide without them hides the master's");
  assert.doesNotMatch(t("ppt/slideLayouts/slideLayout1.xml"), /showMasterSp/);
  // slides keep only their own things, and a copy that was moved
  assert.equal((t("ppt/slides/slide1.xml").match(/<p:sp>|<p:pic>/g) || []).length, 1);
  assert.equal((t("ppt/slides/slide2.xml").match(/<p:sp>|<p:pic>/g) || []).length, 1);
  assert.equal((t("ppt/slides/slide4.xml").match(/<p:pic>/g) || []).length, 1, "the moved logo stays on its slide");
  assert.equal((t("[Content_Types].xml").match(/slideLayout\+xml/g) || []).length, 3);
  assert.equal((t("ppt/slideMasters/slideMaster1.xml").match(/<p:sldLayoutId /g) || []).length, 3);
  // back in: the master's shapes on the slides that show them, marked, and on new slides of it
  const back = readPptx(buf);
  assert.deepEqual(back.slides.map((x) => /data-oa-master="master-1" data-oa-locked/.test(x.html)), [true, true, false, true]);
  assert.match(back.decor.bullets, /data-oa-master="master-1"/);
  assert.equal(back.decor.title, undefined, "a title slide: none, as the file has a layout without them");
  // a deck with none: one layout (a title and a body), as before
  const plain = unzip(pptx({ slides: [{ items: [words("Plain")] }] }));
  assert.ok(plain["ppt/slideLayouts/slideLayout1.xml"] && !plain["ppt/slideLayouts/slideLayout2.xml"]);
  assert.match(plain["ppt/slideLayouts/slideLayout1.xml"].toString(), /name="Title and Content"/);
});

test("a new slide in a deck with decor (a PowerPoint master's logo) starts with its layout's, and can still change layout", () => {
  const decor = { bullets: '<div data-oa-master="master-1" data-oa-locked data-oa-shape="rect" style="position: absolute; left: 0px; top: 0px; width: 1920px; height: 36px"></div>' };
  const deck = { ...normalizeDeck({}), decor };
  const r = apply(deck, [{ op: "slide.add", id: "a", layout: "bullets" }, { op: "slide.add", id: "b", layout: "title" }]);
  r.files = Object.fromEntries(r.files.write);
  assert.match(r.files["slide-a.html"], /<body class="slide layout-bullets">\n  <div data-oa-master="master-1" data-oa-locked[\s\S]*Key points/);
  assert.doesNotMatch(r.files["slide-b.html"], /data-oa-master/, "a title slide: none, as its layout has none");
  assert.ok(L.untouched(r.files["slide-a.html"], "bullets", L.decorOf(r.deck, "bullets")));
  const sw = apply(r.deck, [{ op: "slide.layout", slide: "a", layout: "title" }, { op: "slide.layout", slide: "b", layout: "bullets" }], r.files);
  sw.files = Object.fromEntries(sw.files.write);
  assert.doesNotMatch(sw.files["slide-a.html"], /data-oa-master/);
  assert.match(sw.files["slide-b.html"], /data-oa-master="master-1"/);
  assert.deepEqual(normalizeDeck(sw.deck).decor, decor, "the deck keeps it");
});

test("every slide's words in one answer: never more than 4 MB as it is sent, whatever the alphabet and however long the notes; a slide left out has its file", async () => {
  for (const [what, line, notes] of [["Greek", "Καλημέρα κόσμε ", ""], ["Chinese", "面包房的一周", ""], ["many quotes", '<b class="x" id="y">a</b>\n', ""], ["long notes", "Bread for Monday ", "Say hello. ".repeat(700)]]) {
    const a = (await call("POST", "/api/artifacts", { type: "slides", title: what })).json, long = `<!doctype html><html><head></head><body>${line.repeat(Math.ceil(400000 / line.length))}</body></html>`;
    const ops = Array.from({ length: 14 }, (_, i) => [{ op: "slide.add", id: `s${i}`, layout: "blank" }, { op: "slide.update", slide: `s${i}`, set: { notes } }, { op: "slide.html", slide: `s${i}`, html: long }]).flat();
    for (const some of [ops.slice(0, 21), ops.slice(21)]) { const r = await call("POST", `/api/artifacts/${a.id}/deck/ops`, { ops: some }); assert.equal(r.status, 200, r.text.slice(0, 300)); }
    const sent = Buffer.from(await (await fetch(`${S.url}/api/artifacts/${a.id}/deck?texts=1`)).arrayBuffer()), j = JSON.parse(sent), n = Object.keys(j.texts).length;
    assert.ok(sent.length <= 4e6 + 2000 && sent.length > 3e6, `${what}: ${sent.length} bytes, ${n} slides`);
    assert.ok(n > 0 && n < 14, `${what}: ${n} of 14`);
    assert.equal(j.deck.slides[13].notes || "", notes);
    for (const [f, t] of Object.entries(j.texts)) assert.equal(textHash(t), j.hashes[f]);
  }
});
