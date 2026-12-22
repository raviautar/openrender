// A design's boards while their pictures are still being taken (viewer/design.js): on the hosted site a page's pictures
// can take many seconds the first time, and zoomed out a board is too small for a live frame of its own. So once the
// view rests, a board in view that has no picture gets its live frame however small it is, the middle of the view
// first; when its picture is in and drawn the frame goes again. A thumbs answer that is slow (1.5 s) counts as none
// yet, and one the site couldn't give (502) is asked for again.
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

// The thumbs answer, as this test says: {status, body, wait}. Every other request goes to the test server.
const thumbs = { answers: [], asked: 0 };
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
net.gate = async (url, o) => {
  if (/\/thumbs\?page=/.test(url)) {
    thumbs.asked++;
    const a = thumbs.answers.shift() || { status: 200, body: { available: true, thumbs: {}, pending: 6 } };
    if (a.wait) await new Promise((r) => setTimeout(r, a.wait));
    return json(a.status, a.body);
  }
  return real(url.startsWith("/") ? s.url + url : url, { ...o, signal: undefined });
};
const call = async (p, body) => { const r = await real(s.url + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return r.json(); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const page = await import("../viewer/design.js");
const a = await call("/api/artifacts", { type: "design", title: "Pictures later" });
const N = [1, 2, 3, 4, 5, 6];
const board = (n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><p>Screen ${n}</p>` });
await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: N.map(board) });
// The first answer: pictures available, none taken yet.
thumbs.answers.push({ status: 200, body: { available: true, thumbs: {}, pending: 6 } });
await page.startDesign({ ...a });
const D = page.editorApi;
await until(() => D.item("b6.dc.html"));
const live = () => N.filter((n) => D.item(`b${n}.dc.html`).frame);
// Zoomed out so far that a board is 8 px wide: under the size a board gets a frame at, but in view.
const zoomOut = () => window.openRender.setView(0.02, 100, 50);

test("zoomed out, the boards in view without a picture get their live frames once the view rests", async () => {
  await until(() => thumbs.asked >= 1 && D.S.thumbsFor === D.S.pageId, 3000);
  zoomOut();
  assert.deepEqual(live(), [], "not while it moves");
  await until(() => live().length > 0, 3000);
  assert.ok(live().length >= 4, `the boards in view load, four at a time (${live()})`);
});

test("once a board's picture is in and drawn, its frame goes and the picture shows", async () => {
  await until(() => live().includes(3), 3000);
  const it = D.item("b3.dc.html");
  page.onThumb({ id: a.id, file: "b3.dc.html", url: "/thumbs/b3-390x844.jpg" });
  assert.ok(it.frame, "the picture isn't drawn yet: the frame stays");
  it.img.complete = true; it.img.naturalWidth = 390;
  it.img.dispatchEvent({ type: "load" });
  await until(() => !it.frame, 3000);
  assert.equal(it.img.hidden, false, "the picture shows");
});

test("a page whose pictures are slow to answer gets its frames after 1.5 s; a 502 is asked again", async () => {
  for (const n of N) { const it = D.item(`b${n}.dc.html`); if (it.frame) { it.frame.remove(); it.frame = null; } }
  D.S.active = 0;
  delete D.S.thumbs["b3.dc.html"];
  thumbs.answers.push({ status: 502, body: { error: "could not read the render", again: true } }, { status: 200, wait: 3000, body: { available: true, thumbs: {}, pending: 6 } });
  const before = thumbs.asked;
  await page.refresh();          // as after the tab was away: the pictures are asked for again
  zoomOut();
  await until(() => thumbs.asked > before, 3000);
  await wait(900);
  assert.deepEqual(live(), [], "rested, but the pictures may still come: no frames yet");
  await until(() => live().length > 0, 3000);
  await until(() => thumbs.asked >= before + 2, 5000);
});
