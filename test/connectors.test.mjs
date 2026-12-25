// Arrows that stick (viewer/connectors.js): an arrow's end drawn on a note or a board follows it when it moves or is
// resized, through the browser's edits and an agent's (the server), lets go when the arrow is moved on its own,
// and a pasted copy sticks to the copies. Cycle 1 of the Phoenix run: "arrows don't stick to anything".

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { followOps, rebind } from "../viewer/connectors.js";
import { applyOps, invertOps } from "../viewer/canvas-ops.js";

function canvas() {
  return {
    pages: [{ id: "p1", name: "One" }],
    boards: { "home.dc.html": { x: 500, y: 0, w: 400, h: 300, page: "p1" } },
    order: ["home.dc.html"],
    notes: {
      s1: { text: "Start", x: 0, y: 100, w: 200, page: "p1" },
      r1: { kind: "rect", x: 0, y: 400, w: 100, h: 100, page: "p1" },
      a1: { kind: "arrow", x: 200, y: 120, x2: 500, y2: 150, from: "n:s1", to: "b:home.dc.html", page: "p1" },
      a2: { kind: "line", x: 100, y: 450, x2: 300, y2: 450, from: "n:r1", page: "p1" },
      free: { kind: "arrow", x: 0, y: 0, x2: 10, y2: 10, page: "p1" },
    },
    noteOrder: ["s1", "r1", "a1", "a2", "free"],
  };
}
const run = (c, ops) => applyOps(c, followOps(c, ops)).canvas;

test("an arrow's ends follow the note and the board they stick to", () => {
  let c = run(canvas(), [{ op: "note.update", id: "s1", set: { x: -100, y: 300 } }]);
  assert.deepEqual([c.notes.a1.x, c.notes.a1.y, c.notes.a1.x2, c.notes.a1.y2], [100, 320, 500, 150], "the start moved with the note");
  assert.equal(c.notes.a1.from, "n:s1");
  c = run(c, [{ op: "board.update", file: "home.dc.html", set: { x: 900, y: 100 } }]);
  assert.deepEqual([c.notes.a1.x2, c.notes.a1.y2], [900, 250], "the end moved with the board");
  assert.deepEqual(c.notes.free, canvas().notes.free, "an arrow that sticks to nothing stays");
});

test("a resized thing keeps the end at the same place on it", () => {
  const c = run(canvas(), [{ op: "note.update", id: "r1", set: { w: 200, h: 50 } }]);
  assert.deepEqual([c.notes.a2.x, c.notes.a2.y], [200, 425], "the right edge, half way down, stays there");
});

test("an arrow moved with what it sticks to stays on it; moved alone, it lets go", () => {
  // Both in the selection: the move carries the arrow already, and it keeps hold.
  const both = [
    { op: "note.update", id: "s1", set: { x: 50, y: 150 } },
    { op: "note.update", id: "a1", set: { x: 250, y: 170, x2: 550, y2: 200 } },
  ];
  let c = run(canvas(), both);
  assert.deepEqual([c.notes.a1.x, c.notes.a1.y, c.notes.a1.x2, c.notes.a1.y2], [250, 170, 550, 200]);
  assert.equal(c.notes.a1.from, "n:s1");
  assert.equal(c.notes.a1.to, undefined, "the board didn't move with it: that end let go");
  // Alone: both ends let go.
  c = run(canvas(), [{ op: "note.update", id: "a1", set: { x: 0, y: 900, x2: 10, y2: 990 } }]);
  assert.equal(c.notes.a1.from, undefined);
  assert.equal(c.notes.a1.to, undefined);
  // An end dragged onto something else holds that (the editor sets it).
  c = run(canvas(), [{ op: "note.update", id: "a1", set: { x2: 50, y2: 450, to: "n:r1" } }]);
  assert.equal(c.notes.a1.to, "n:r1");
  assert.equal(c.notes.a1.from, "n:s1");
});

test("undo puts the arrow back where it was, still stuck", () => {
  const c0 = canvas();
  const ops = followOps(c0, [{ op: "note.update", id: "s1", set: { x: -100, y: 300 } }]);
  const inv = invertOps(c0, ops);
  const c1 = applyOps(c0, ops).canvas;
  const back = applyOps(c1, followOps(c1, inv)).canvas;
  assert.deepEqual({ ...back.notes }, c0.notes);
});

test("a locked arrow and a removed thing are left alone; ops without moves pass through as they are", () => {
  const c0 = canvas();
  c0.notes.a1.locked = true;
  const ops = [{ op: "note.update", id: "s1", set: { x: 9 } }];
  assert.equal(followOps(c0, ops), ops);
  const text = [{ op: "note.update", id: "s1", set: { text: "Hi" } }];
  assert.equal(followOps(canvas(), text), text);
  const gone = followOps(canvas(), [{ op: "note.update", id: "s1", set: { x: 9 } }, { op: "note.remove", id: "s1" }]);
  assert.equal(gone.length, 2);
});

test("from and to are checked: n:<id> or b:<file>", () => {
  assert.throws(() => applyOps(canvas(), [{ op: "note.update", id: "a1", set: { from: 3 } }]), /from is "n:<note id>"/);
  assert.throws(() => applyOps(canvas(), [{ op: "note.update", id: "a1", set: { to: "s1" } }]), /to is/);
  applyOps(canvas(), [{ op: "note.update", id: "a1", set: { to: null } }]);
});

test("a pasted arrow sticks to the copies of what came with it, and lets go of the rest", () => {
  const n = rebind({ kind: "arrow", from: "n:s1", to: "b:home.dc.html" }, new Map([["n:s1", "n:s9"]]));
  assert.equal(n.from, "n:s9");
  assert.equal("to" in n, false);
});

test("the server: an agent moving a note carries the arrows stuck to it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-conn-"));
  const { openStore } = await import("../lib/store.mjs");
  const store = openStore({ dataDir: dir, canvasesDir: path.join(dir, "canvases") });
  const { id } = store.create({ type: "design", title: "Arrows" });
  const { canvas: c } = store.readCanvas(id);
  const ops = [
    { op: "note.add", id: "s1", note: { text: "Start", x: 0, y: 100, w: 200, page: c.pages[0].id } },
    { op: "note.add", id: "a1", note: { kind: "arrow", x: 200, y: 120, x2: 400, y2: 120, from: "n:s1", page: c.pages[0].id } },
  ];
  store.canvasOps(id, ops);
  store.canvasOps(id, [{ op: "note.update", id: "s1", set: { x: 100, y: 200 } }]);
  const after = store.readCanvas(id).canvas;
  fs.rmSync(dir, { recursive: true, force: true });
  assert.deepEqual([after.notes.a1.x, after.notes.a1.y], [300, 220]);
});

test("a stuck end shows on its thing's edge, not across its words", async () => {
  const { edgePoint, shownEnds } = await import("../viewer/connectors.js");
  const sticky = { x: 0, y: 0, w: 200, h: 100 };
  // From the middle of the sticky to a point to its right: the start moves to the right edge, 4 px out.
  assert.deepEqual(edgePoint(400, 50, 100, 50, sticky).map(Math.round), [204, 50]);
  // An end outside the box stays where it is; so does a line with both ends inside.
  assert.deepEqual(edgePoint(400, 50, 300, 50, sticky), [300, 50]);
  assert.deepEqual(edgePoint(150, 50, 100, 50, sticky), [100, 50]);
  // The other end just outside the edge: the end stops at that end, never behind it (the head would flip).
  assert.deepEqual(edgePoint(202, 50, 100, 50, sticky), [202, 50]);
  const n = { kind: "arrow", x: 100, y: 50, x2: 400, y2: 50, from: "n:s" };
  const e = shownEnds(n, (k) => (k === "n:s" ? sticky : null));
  assert.equal(Math.round(e.x), 204);
  assert.equal(e.x2, 400);
});

test("an end given a new thing and no new place goes onto it; one placed with it, or on it already, stays", () => {
  const c0 = canvas();
  c0.boards["far.dc.html"] = { x: -900, y: 0, w: 400, h: 300, page: "p1" };
  let c = run(c0, [{ op: "note.update", id: "a1", set: { to: "b:far.dc.html" } }]);
  assert.deepEqual([c.notes.a1.x2, c.notes.a1.y2, c.notes.a1.to], [-700, 150, "b:far.dc.html"], "in the new board's middle");
  assert.deepEqual([c.notes.a1.x, c.notes.a1.y], [200, 120], "the other end stays");
  c = run(c0, [{ op: "note.update", id: "a1", set: { to: "b:far.dc.html", x2: -600, y2: 10 } }]);
  assert.deepEqual([c.notes.a1.x2, c.notes.a1.y2], [-600, 10], "placed with it: where it was put");
  c = run(c0, [{ op: "note.update", id: "a2", set: { to: "b:home.dc.html" } }]);
  assert.deepEqual([c.notes.a2.x2, c.notes.a2.y2], [700, 150]);
  const onIt = [{ op: "note.update", id: "a1", set: { to: "b:home.dc.html" } }];
  assert.equal(followOps(canvas(), onIt), onIt, "on it already: as it was");
  c = run(c0, [{ op: "note.update", id: "free", set: { from: "n:r1" } }]);
  assert.deepEqual([c.notes.free.x, c.notes.free.y], [50, 450], "a start onto a note");
});
