// A deck zoomed in on part of a slide, then the iPad turned (or the window made wider): what was in the middle stays in
// the middle, as on a board and in a design. A fitted slide fits again instead.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, resized } from "./deck-page.mjs";

let S, page, id;
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json", connection: "close" }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
before(async () => {
  S = await startServer({ watch: false, browser: null });
  id = (await call("POST", "/api/artifacts", { type: "slides", title: "Turn" })).id;
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Bikes by the station" } }] });
  page = await openDeck(S.url, id);
});
after(async () => { await S.stop(); setTimeout(() => process.exit(), 50); });

test("zoomed in, a wider stage keeps the slide's middle point in the middle; turned back it is where it was", async () => {
  const D = page.deck.editorApi, st = D.S, stage = D.stage;
  const size = (w, h) => page.in(() => { Object.defineProperty(stage, "clientWidth", { get: () => w, configurable: true }); Object.defineProperty(stage, "clientHeight", { get: () => h, configurable: true }); resized(stage); });
  size(820, 1000);
  Object.assign(st, { fit: false, z: st.z * 2, tx: st.tx - 300, ty: st.ty - 200 });   // zoomed in, as two fingers would
  const v0 = { z: st.z, tx: st.tx, ty: st.ty };
  const mid0 = { x: (410 - v0.tx) / v0.z, y: (500 - v0.ty) / v0.z };
  size(1180, 640);
  const mid1 = { x: (590 - st.tx) / st.z, y: (320 - st.ty) / st.z };
  assert.equal(st.z, v0.z);
  assert.ok(Math.abs(mid1.x - mid0.x) < 0.5 && Math.abs(mid1.y - mid0.y) < 0.5, JSON.stringify({ mid0, mid1 }));
  size(820, 1000);
  assert.deepEqual({ tx: st.tx, ty: st.ty }, { tx: v0.tx, ty: v0.ty });
});
