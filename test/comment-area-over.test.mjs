// An area comment on a design's canvas over two screens (on neither alone): the server keeps what it lay over, so when
// the two merge into one (one removed, the other moved) it stays on what is left, and says what is gone; with nothing
// left it says what it was on (lib/comments.mjs lay, viewer/comment-area.js overOf, overNow).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

test("an area over two screens stays on what is left of them when they merge, and says what is gone", async () => {
  const s = await startServer({ watch: false, browser: null });
  const call = async (method, p, body) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const d = await call("POST", "/api/artifacts", { type: "design", title: "Bike repair" });
    const H = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;
    await call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "n-5.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "n.5" }, html: H("Booked") },
      { op: "board.add", file: "n-6.dc.html", entry: { x: 500, y: 0, w: 390, h: 844, title: "n.6" }, html: H("Being fixed") },
      { op: "board.add", file: "far.dc.html", entry: { x: 3000, y: 0, w: 390, h: 844, title: "Far" }, html: H("Far") },
    ] });
    const t = await call("POST", `/api/artifacts/${d.id}/comments`, { text: "Merge these two", anchor: { x: 100, y: 200, w: 700, h: 300 }, page: "p1" });
    assert.deepEqual(t.anchor.over.map((o) => [o.board, o.title, o.x, o.y]), [["n-6.dc.html", "n.6", -400, 200], ["n-5.dc.html", "n.5", 100, 200]]);
    const read = async () => (await call("GET", `/api/comments?id=${d.id}&as=agent`)).find((x) => x.thread === t.id).anchor;
    let an = await read();
    assert.deepEqual([an.x, an.y, an.on, an.was_on], [100, 200, ["n.6", "n.5"], undefined]);
    // merged: n.5 goes, n.6 moves to where the row goes on
    await call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.remove", file: "n-5.dc.html" }, { op: "board.update", file: "n-6.dc.html", set: { x: 2000, y: 100 } }] });
    an = await read();
    assert.deepEqual([an.x, an.y, an.on, an.was_on], [1600, 300, ["n.6"], ["n.5 (artboard, gone)"]]);
    // both gone: where it was, and what it was on
    await call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.remove", file: "n-6.dc.html" }] });
    an = await read();
    assert.deepEqual([an.x, an.y, an.on, an.was_on], [100, 200, undefined, ["n.6 (artboard, gone)", "n.5 (artboard, gone)"]]);
    // moved by hand onto the far board alone: what it lies over now
    const moved = await call("PATCH", `/api/artifacts/${d.id}/comments/${t.id}`, { anchor: { x: 3010, y: 10 } });
    assert.deepEqual(moved.anchor.over.map((o) => o.board), ["far.dc.html"]);
  } finally { await s.stop(); }
});
