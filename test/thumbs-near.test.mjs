// A big design's small pictures (viewer/design.js): the page asks for those of the boards in view and just around it
// (half a view each way), not all the page's: on the hosted site each needs its pictures fetched first, and a big design
// has hundreds. A board it gets near later is asked for once the view rests; left alone, the page asks for a few more
// (&more=) while the design says some are still missing (left), so its other pages have theirs by the time he goes there.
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

// The thumbs answers: what the test says, else none and nothing missing. Every other request goes to the test server.
const asks = [], answers = [];
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
net.gate = async (url, o) => {
  if (/\/thumbs\?page=/.test(url)) { asks.push(new URL(url, "http://x").searchParams); return json(200, answers.shift() || { available: true, thumbs: {}, pending: 0, left: 0 }); }
  return real(url.startsWith("/") ? s.url + url : url, { ...o, signal: undefined });
};
const call = async (p, body) => { const r = await real(s.url + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return r.json(); };

const page = await import("../viewer/design.js");
const a = await call("/api/artifacts", { type: "design", title: "Pictures near" });
const N = [1, 2, 3, 4, 5, 6];
await call(`/api/artifacts/${a.id}/canvas/ops`, { ops: N.map((n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><p>Screen ${n}</p>` })) });
const pageId = (await call(`/api/artifacts/${a.id}/canvas`)).canvas.pages?.[0]?.id ?? "p1";
// The page opens where it was last looked at (a reload in this tab): at half size on the first boards. The stage is
// 600 x 200, so b1 to b3 are in view, b4 within half a view of it, b5 and b6 further away.
sessionStorage.setItem(`oa-view:${a.id}`, JSON.stringify({ [pageId]: { z: 0.5, tx: -250, ty: 0, w: 600, h: 200 } }));
answers.push({ available: true, thumbs: {}, pending: 3, left: 6 });
await page.startDesign({ ...a });
const D = page.editorApi;
const named = (q) => (q.get("boards") || "").split(",").filter(Boolean).sort();

test("the first ask names only the boards in view and just around it", async () => {
  await until(() => asks.length >= 1, 3000);
  assert.equal(D.S.z, 0.5, "opened where it was");
  assert.deepEqual(named(asks[0]), ["b1.dc.html", "b2.dc.html", "b3.dc.html", "b4.dc.html"]);
  assert.equal(asks[0].get("more"), null);
});

test("moved on to boards never asked for, the page asks for those once the view rests", async () => {
  answers.push({ available: true, thumbs: { "b1.dc.html": "/thumbs/1.jpg", "b2.dc.html": "/thumbs/2.jpg", "b3.dc.html": "/thumbs/3.jpg", "b4.dc.html": "/thumbs/4.jpg" }, pending: 0, left: 2 });
  const n = asks.length;
  window.openRender.setView(0.5, -1500, 0);
  await until(() => asks.length > n && named(asks.at(-1)).includes("b5.dc.html"), 4000);
  assert.deepEqual(named(asks.at(-1)), ["b5.dc.html", "b6.dc.html"], "the two never asked for, not b4 again");
});

test("left alone with pictures still missing, it asks for a few more; with none missing, it stops", async () => {
  answers.length = 0;
  answers.push({ available: true, thumbs: {}, pending: 0, left: 2 }, { available: true, thumbs: {}, pending: 0, left: 0 });
  const n = asks.length;
  window.openRender.setView(0.5, -1400, 0);
  await until(() => asks.slice(n).some((q) => q.get("more")), 15000);
  assert.equal(asks.slice(n).find((q) => q.get("more")).get("more"), "3");
  await until(() => answers.length === 0, 15000);      // the next few more, answered with none missing
  await new Promise((r) => setTimeout(r, 300));
  const m = asks.length;
  await new Promise((r) => setTimeout(r, 7500));
  assert.ok(!asks.slice(m).some((q) => q.get("more")), "none missing: no more asks");
});
