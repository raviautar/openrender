// Zooming a design (viewer/design.js): while the zoom changes, a board that has a picture shows the picture and its live
// frame is hidden, because the browser draws every live frame anew at each new scale and that was most of the time a
// zoom took. The frames come back once the zoom rests. Panning keeps them; a board being played or with something
// selected inside stays live; a board without a picture stays live.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { until, realFetch as real, net } from "./sheet-page.mjs";
import { startServer } from "./helpers.mjs";

const BODY = '<header class="subbar"><div class="left"></div><div class="right"></div></header><button id="more-btn"></button><main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main><div id="toolbar"></div>'
  + '<div id="zoom"></div><div id="pages"></div><div id="empty"></div><button id="page-button"><span id="page-name"></span><span id="page-count"></span></button><button id="play-btn"></button>'
  + '<ul id="page-list" hidden></ul><div id="zoom-menu" hidden></div><button id="zoom-button"></button><span id="zoom-value"></span><button id="undo"></button><button id="redo"></button>';
const doc = globalThis.document;
after(() => setTimeout(() => process.exit(), 50));
const El = doc.createElement("div").constructor;
globalThis.CSS ||= { escape: (t) => t };
globalThis.SVGElement ||= class {};
const box = { getBoundingClientRect: () => ({ width: 10, height: 10 }), childElementCount: 0 };
for (const [k, get] of Object.entries({ firstElementChild() { return this.children[0] ?? null; }, lastElementChild() { return this.children.at(-1) ?? null; }, lastChild() { return this.childNodes.at(-1) ?? box; }, childElementCount() { return this.children.length; } })) if (!(k in El.prototype)) Object.defineProperty(El.prototype, k, { get });
doc.fonts ||= { ready: Promise.resolve(), addEventListener() {} };
doc.body.innerHTML = BODY;
const s = await startServer({ watch: false });
after(() => s.stop());
net.gate = (url, o) => real(url.startsWith("/") ? s.url + url : url, { ...o, signal: undefined });
const call = async (p, body) => { const r = await real(s.url + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return r.json(); };
const page = await import("../viewer/design.js");
const a = await call("/api/artifacts", { type: "design", title: "Zoom" });
const board = (n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><p>Screen ${n}</p>` });
await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [board(1), board(2), board(3), board(4)] });
await page.startDesign({ ...a });
const D = page.editorApi;
await until(() => D.item("b4.dc.html"));

// Each board as it is with a live frame loaded; 1 to 3 have a picture, 4 has none.
for (const n of [1, 2, 3, 4]) {
  const it = D.item(`b${n}.dc.html`);
  it.frame = doc.createElement("iframe");
  it.el.append(it.frame);
  it.loading = false;
  if (n < 4) it.img = Object.assign(doc.createElement("img"), { complete: true, naturalWidth: 390 });
}
const still = () => [1, 2, 3, 4].filter((n) => D.item(`b${n}.dc.html`).el.classList.contains("still"));
const view = () => window.openRender.view;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("while the zoom changes, the boards with a picture show it; their live frames come back once it rests", async () => {
  D.item("b3.dc.html").pinned = true;           // something selected inside it
  const v = view();
  window.openRender.setView(v.z * 1.1, v.tx, v.ty);
  assert.deepEqual(still(), [1, 2], "pictures in place of the frames; not the one with a selection inside, not one without a picture");
  await wait(120);
  window.openRender.setView(view().z * 1.1, v.tx, v.ty);
  await wait(120);
  assert.deepEqual(still(), [1, 2], "still zooming: still the pictures");
  await until(() => still().length === 0, 2000);
  D.item("b3.dc.html").pinned = false;
});

test("a pan keeps the live frames", async () => {
  const v = view();
  window.openRender.setView(v.z, v.tx + 200, v.ty - 50);
  window.openRender.setView(v.z, v.tx + 400, v.ty - 100);
  assert.deepEqual(still(), []);
});

test("a board changed since its picture was taken stays live while zooming, until its new picture is in", async () => {
  const it = D.item("b2.dc.html");
  D.S.thumbs["b2.dc.html"] = "/thumbs/old-390x844.jpg";
  page.onChange(`${D.S.boardDir}b2.dc.html`, {});            // an agent wrote it
  const v = view();
  window.openRender.setView(v.z * 1.1, v.tx, v.ty);
  assert.deepEqual(still(), [1, 3], "the changed board keeps its live frame: its picture is old");
  await until(() => still().length === 0, 2000);
  page.onThumb({ id: a.id, file: "b2.dc.html", url: "/thumbs/new-390x844.jpg" });
  it.img.complete = true; it.img.naturalWidth = 390;
  for (const n of [1, 2, 3]) { const x = D.item(`b${n}.dc.html`); x.frame ||= doc.createElement("iframe"); }   // (the page here has no size: its rest drops them)
  window.openRender.setView(view().z * 1.1, v.tx, v.ty);
  assert.deepEqual(still(), [1, 2, 3], "with its new picture it shows that while zooming");
  await until(() => still().length === 0, 2000);
});

test("once the zoom rests the frames come back one per frame, the board nearest the middle first", async () => {
  for (const n of [1, 2, 3]) { const x = D.item(`b${n}.dc.html`); x.frame ||= doc.createElement("iframe"); x.img.complete = true; x.img.naturalWidth = 390; }
  const frames = [], real = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => { frames.push(fn); return frames.length; };
  try {
    const v = view();
    window.openRender.setView(v.z * 1.1, v.tx, v.ty);
    assert.deepEqual(still(), [1, 2, 3]);
    await wait(260);                                   // rested
    const S = D.S, mid = (n) => { const b = D.item(`b${n}.dc.html`).b; return Math.hypot(b.x + b.w / 2 - (300 - S.tx) / S.z, b.y + b.h / 2 - (100 - S.ty) / S.z); };
    const first = [1, 2, 3].sort((p, q) => mid(p) - mid(q))[0];
    assert.equal(still().length, 2, "one frame back at once");
    assert.ok(!still().includes(first), "the one nearest the middle");
    for (let k = 1; still().length && k < 10; k++) { frames.splice(0).forEach((f) => f()); assert.equal(still().length, Math.max(0, 2 - k), "one more each frame"); }
  } finally { globalThis.requestAnimationFrame = real; }
});
