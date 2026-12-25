// Undo of an edit inside an artboard or a slide gives the file back byte for byte, so what was written as &mdash; stays a
// dash, an icon goes back in front of its word, and the step before it can still be undone.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import * as B from "../viewer/board-source.js";
import { applyDeckOps, emptyDeck, undoOf } from "../viewer/deck-ops.js";
import { applyEdits, undoOp } from "../viewer/canvas-undo.js";
import { invertOps } from "../viewer/canvas-ops.js";
import { rescaleSlide } from "../viewer/slide-layouts.js";
import { applyOps as applyMotion, emptyMotion, patchOf } from "../viewer/motion-ops.js";
import { applyBoardOps, emptyBoard } from "../viewer/board-ops.js";
import { undoOf as undoOfBoard } from "../viewer/board-undo.js";
import { applySheetOps, emptyBook, emptySheet, normalizeSheet } from "../viewer/sheet-ops.js";

let srv;
before(async () => { srv = await startServer({ watch: false, browser: null }); });
after(async () => { await srv?.stop(); });
const page = (body) => `<!doctype html>\n<html><head></head>\n<body>${body}</body></html>\n`;
const there = (s, edit) => { const r = B.applyEdits(s, [edit]); return { ...r, back: B.applyEdits(r.text, r.inverse).text }; };

test("words typed over ones with signs written by name: Undo shows the signs, not their names", () => {
  const s = page('<h1 style="color:red">Fresh bread &mdash; every\n   morning &copy; 2026 &rarr;</h1>');
  assert.equal(B.textOf(B.nodeAt(B.parse(s), [0]), s), "Fresh bread — every morning © 2026 →");
  const r = there(s, { path: [0], tag: "h1", text: "Rolls" });
  assert.equal(r.inverse[0].text, "Fresh bread — every morning © 2026 →", "what the open page shows");
  assert.equal(r.back, s);
});

test("an icon taken out of a button comes back in front of the word", () => {
  const s = page("<button><svg viewBox='0 0 1 1'></svg> Save</button><p>Some <b>big</b> and <i>small</i> words</p>");
  assert.equal(there(s, { op: "remove", path: [0, 0] }).back, s);
  assert.equal(there(s, { op: "remove", path: [1, 1] }).back, s);
  assert.equal(there(s, { op: "replace", path: [1, 0], html: "" }).back, s);
  assert.equal(there(s, { op: "move", path: [1, 0], index: 1 }).back, s);
});

test("a style that is there twice: the one that counts is changed, and Undo gives both back", () => {
  const s = page('<div style="height:100vh;height:100dvh;color:#333">x</div>');
  const r = there(s, { path: [0], style: { height: "400px" } });
  assert.match(r.text, /height: 100vh; height: 400px/);
  assert.equal(r.back, s);
  const gone = there(s, { path: [0], style: { height: null } });
  assert.doesNotMatch(gone.text, /height/);
  assert.equal(gone.back, s);
});

test("what someone changed since stays: Undo gives back the source only of what still says the same", () => {
  const s = page('<div style="left:1px;top:2px" title="a">x &amp; y</div>'), r = B.applyEdits(s, [{ path: [0], tag: "div", style: { left: "9px" } }]);
  const theirs = r.text.replace('title="a"', 'title="theirs"').replace("top: 2px", "top: 5px");
  const back = B.applyEdits(theirs, r.inverse).text;
  assert.match(back, /title="theirs"/);
  assert.match(back, /left: 1px; top: 5px/);
  // and what an undo carries can't put anything in that isn't said
  const bad = B.applyEdits(s, [{ path: [0], tag: "div", style: { left: "1px" }, raw: { tag: '<div style="left:1px;top:2px" title="a" onclick="x()">' } }]).text;
  assert.doesNotMatch(bad, /onclick/);
  assert.doesNotMatch(B.applyEdits(s, [{ path: [0], tag: "div", text: "x & y", raw: { inner: "x &amp; y<img src=x>" } }]).text, /img/);
});

test("an artboard duplicated, a thing in the copy moved: Undo twice takes back both", async () => {
  const call = async (p, body) => { const r = await fetch(srv.url + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  const id = (await call("/api/artifacts", { type: "design", title: "T" })).body.id, at = `/api/artifacts/${id}`, html = page('<div style="position:absolute;left:10px;top:20px">Bread</div>');
  const c = (await call(`${at}/canvas`)).body.canvas, entry = { x: 0, y: 0, w: 390, h: 844, page: c.pages[0].id };
  const out = applyEdits(c, [{ op: "board.add", file: "A-copy.dc.html", entry, html }]), inverse = invertOps(c, out.ops);
  const send = async (ops) => { const r = await call(`${at}/canvas/ops`, { ops }); assert.equal(r.status, 200, r.body.error); };
  await send(out.ops);
  const moved = B.applyEdits(html, [{ path: [0], style: { left: "60px" } }]);
  await send([{ op: "board.html", file: "A-copy.dc.html", html: moved.text, base: B.textHash(html) }]);
  await send([{ op: "board.html", file: "A-copy.dc.html", html: B.applyEdits(moved.text, moved.inverse).text, base: B.textHash(moved.text) }]);
  await send([undoOp(inverse, out.ops, c.pages[0].id)]);
  assert.deepEqual((await call(`${at}/canvas`)).body.canvas.boards, {});
});

// A deck as the page has it: its files and what each step gives to undo it.
function deck() {
  let d = emptyDeck(), files = {};
  const run = (ops) => { const g = applyDeckOps(d, ops.map((o) => ({ ...o, undo: true })), { read: (f) => files[f] ?? null }); d = g.deck; for (const f of g.files.remove) delete files[f]; for (const [f, h] of g.files.write) files[f] = h; return undoOf(g.results); };
  return { run, get d() { return d; }, get files() { return files; } };
}
const slide = '<!doctype html><html><head></head><body class="slide"><h1>Bread</h1><div style="position:absolute;left:33px;top:20px;width:301px;background:url(&quot;a;left:1px.png&quot;)">x</div></body></html>';

test("a deck made 4:3 and back is as it was, and the slide added before that can still be undone", () => {
  const k = deck(), add = k.run([{ op: "slide.add", id: "s1", html: slide }]), was = { ...k.files };
  const size = k.run([{ op: "deck.update", size: "4:3" }]);
  assert.match(k.files["slide-s1.html"], /left:24\.75px;top:20px;width:225\.75px;background:url\(&quot;a;left:1px\.png&quot;\)/);
  k.run(size);
  assert.deepEqual(k.files, was);
  k.run(add);
  assert.deepEqual(k.d.slides, []);
  assert.equal(rescaleSlide(slide, "16:9", "16:9"), slide);
});

test("another layout for a slide, undone: the layout is what it was, so the same one can be picked again", () => {
  const k = deck();
  k.run([{ op: "slide.add", id: "s1", html: slide }]);
  const undo = k.run([{ op: "slide.layout", slide: "s1", layout: "bullets" }]);
  assert.equal(k.d.slides[0].layout, "bullets");
  const redo = k.run(undo);
  assert.equal(k.d.slides[0].layout, undefined);
  k.run(redo);
  assert.equal(k.d.slides[0].layout, "bullets");
});

test("a sheet's frozen columns: Undo, Redo, and a choice of none is still there when the file is read again", () => {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, run = (ops) => applySheetOps(m, ops).undo;
  const redo = run(run([{ op: "freeze", sheet: "s1", cols: 1 }]));
  assert.deepEqual(m.sheets.s1.frozen, { rows: 0, cols: 0 });
  run(redo);
  assert.deepEqual(m.sheets.s1.frozen, { rows: 0, cols: 1, colsSet: true });
  run([{ op: "freeze", sheet: "s1", cols: 0 }]);
  assert.deepEqual(normalizeSheet(JSON.parse(JSON.stringify(m.sheets.s1))).frozen, { rows: 0, cols: 0, colsSet: true });
});

test("an animation's caption style set, undone and done again is on the server too", () => {
  const was = emptyMotion(), now = applyMotion(was, [{ op: "doc.set", set: { captionStyle: { size: 40 } } }]).motion;
  const back = applyMotion(now, [patchOf(now, was)]).motion;
  assert.equal(back.captionStyle, undefined);
  assert.deepEqual(applyMotion(back, [patchOf(back, now)]).motion.captionStyle, { size: 40 });
});

test("a locked arrow goes with its notes to another page, and back with them on Undo", () => {
  let b = emptyBoard();
  const run = (ops) => { b = applyBoardOps(b, ops, { defaultPage: "p1" }).board; };
  run([{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "One" } }, { op: "item.add", id: "n2", item: { kind: "sticky", x: 400, y: 0, w: 180, h: 180, text: "Two" } },
    { op: "item.add", id: "a1", item: { kind: "connector", from: { item: "n1" }, to: { item: "n2" } } }, { op: "item.update", id: "a1", set: { locked: true } }, { op: "page.add", page: { id: "p2", name: "Later" } }]);
  const was = b;
  run([{ op: "item.update", id: "n1", set: { page: "p2" } }, { op: "item.update", id: "n2", set: { page: "p2" } }]);
  assert.equal(b.items.a1.page, "p2");
  run([undoOfBoard(was, b)]);
  assert.deepEqual(["n1", "n2", "a1"].map((id) => b.items[id].page), ["p1", "p1", "p1"]);
  assert.equal(b.items.a1.locked, true);
});
