// Comments on an area of a slide (viewer/slides.js's comment host, viewer/comment-area.js): what of the rectangle counts, what
// it sits on, its words for the agent as list_comments reads them, and a finger's tap that isn't taken for one.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDeck, until } from "./deck-page.mjs";
import { areaOn, cutTo, tapOnly } from "../viewer/comment-area.js";

let S, page, id;
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json", connection: "close" }, body: body ? JSON.stringify(body) : undefined }), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
before(async () => {
  S = await startServer({ watch: false, browser: null });
  id = (await call("POST", "/api/artifacts", { type: "slides", title: "Review" })).id;
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Churn fell by half" } }, { op: "slide.add", id: "two", layout: "title", text: { title: "Next" } }] });
  page = await openDeck(S.url, id);
});
after(async () => { await S.stop(); setTimeout(() => process.exit(), 50); });

test("the part of a rectangle that is on the slide counts; one beside it makes nothing", async () => {
  await page.frame();
  const host = page.deck.commentHost(), [{ board, box }] = host.areas();
  assert.equal(board, page.cur.file);
  assert.deepEqual(page.in(() => host.cutArea({ x: -40, y: 100, w: 140, h: 50 })), { x: 0, y: 100, w: 100, h: 50 });
  assert.equal(host.cutArea({ x: -200, y: 10, w: 100, h: 100 }), null);
  assert.equal(host.cutArea({ x: box.w - 2, y: 0, w: 300, h: 300 }), null, "a sliver");
  assert.deepEqual(areaOn(host.cutArea({ x: -900, y: -900, w: 9000, h: 9000 }), host.areas()), { board });
  assert.deepEqual(cutTo({ x: 1, y: 1, w: 5, h: 5 }, { x: 0, y: 0, w: 10, h: 10 }), { x: 1, y: 1, w: 5, h: 5 });
});

test("what is in it is read from the slide, and the agent gets the slide, the rectangle and the words", async () => {
  const host = page.deck.commentHost(), file = page.cur.file;
  let inside = null;
  await until(async () => (inside = await page.in(() => host.describeArea(file, { x: 0, y: 0, w: 400, h: 200 })))?.length, "the words");
  assert.ok(inside.some((w) => w.includes("Churn fell by half")), JSON.stringify(inside));
  const t = await call("POST", `/api/artifacts/${id}/comments`, { text: "Roomier here", page: "one", anchor: { board: file, x: 10, y: 20, w: 400, h: 200, inside } });
  const spot = await call("POST", `/api/artifacts/${id}/comments`, { text: "A spot", page: "one", anchor: { board: file, x: 10, y: 20, element: "Heading" } });
  const by = Object.fromEntries((await call("GET", `/api/comments?id=${id}`)).map((x) => [x.thread, x]));
  const { anchor, page: on } = by[t.id];
  assert.deepEqual([anchor.slide, anchor.slideId, anchor.file, anchor.x, anchor.y], [page.order.split(" ").indexOf("one") + 1, "one", `project/${file}`, 10, 20]);
  assert.deepEqual(anchor.area, { w: 400, h: 200 });
  assert.deepEqual(anchor.inside, inside);
  assert.equal(on.id, "one");
  assert.ok(!("area" in by[spot.id].anchor));
  // The slide deleted since: the area is still said, and that it is gone.
  await call("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.remove", slide: "one" }] });
  const gone = (await call("GET", `/api/comments?id=${id}`)).find((x) => x.thread === t.id).anchor;
  assert.equal(gone.gone, true);
  assert.deepEqual(gone.area, { w: 400, h: 200 });
});

test("a finger that lifts where it was taps; one that moved, a second one or a held one doesn't", () => {
  const run = (then) => {
    const on = new Map(), doc = { addEventListener: (t, fn) => on.set(t, fn), removeEventListener: (t, fn) => { if (on.get(t) === fn) on.delete(t); } };
    let n = 0;
    const stop = tapOnly({ pointerId: 7, clientX: 50, clientY: 50 }, () => n++, { doc });
    then({ fire: (t, o) => on.get(t)?.({ pointerId: 7, clientX: 50, clientY: 50, ...o }), stop });
    return [n, on.size];
  };
  assert.deepEqual(run(({ fire }) => fire("pointerup", { clientX: 53 })), [1, 0]);
  assert.deepEqual(run(({ fire }) => fire("pointerup", { clientX: 90 })), [0, 0]);
  assert.deepEqual(run(({ fire }) => { fire("pointerdown", { pointerId: 8 }); fire("pointerup"); }), [0, 0]);
  assert.deepEqual(run(({ fire, stop }) => { stop(); fire("pointerup"); }), [0, 0]);
});
