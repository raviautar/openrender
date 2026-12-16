// Whiteboard connectors that go back along a flow: round the row, not back through it, and never on the same
// line as another connector between the same two items.

import { test } from "node:test";
import assert from "node:assert/strict";
import { route, detour, spreadSides } from "../viewer/board-geom.js";

// A row: Types email -> Checks (a diamond, a bit taller) -> Sees what to fix.
const boxes = {
  a: { x: 0, y: 10, w: 200, h: 100 },
  d: { x: 296, y: 0, w: 180, h: 120 },
  c: { x: 572, y: 10, w: 200, h: 100 },
};
const boxFor = (id) => boxes[id];
const obstacles = Object.entries(boxes).map(([id, b]) => ({ id, ...b }));

function crossesBox(pts, b) {
  for (let i = 1; i < pts.length; i++) {
    const [p, q] = [pts[i - 1], pts[i]];
    if (Math.max(p.x, q.x) > b.x + 0.5 && Math.min(p.x, q.x) < b.x + b.w - 0.5 && Math.max(p.y, q.y) > b.y + 0.5 && Math.min(p.y, q.y) < b.y + b.h - 0.5) return true;
  }
  return false;
}
const rightAngles = (pts) => pts.every((p, i) => !i || p.x === pts[i - 1].x || p.y === pts[i - 1].y);

test("a back edge with bottom sides runs under the row, clear of the diamond between", () => {
  const pts = route({ from: { item: "c", side: "bottom" }, to: { item: "a", side: "bottom" } }, boxFor, obstacles);
  assert.deepEqual(pts.sides, ["bottom", "bottom"]);
  assert.deepEqual(pts[0], { x: 672, y: 110 });
  assert.deepEqual(pts[pts.length - 1], { x: 100, y: 110 });
  assert.ok(rightAngles(pts));
  for (const b of Object.values(boxes)) assert.ok(!crossesBox(pts, b), JSON.stringify(pts));
  // The run under the row clears the diamond's bottom.
  const low = Math.max(...pts.map((p) => p.y));
  assert.ok(low >= 120 + 10, `runs at ${low}, under the diamond`);
});

test("a deeper item in the way pushes the run further down", () => {
  const extra = [...obstacles, { id: "x", x: 300, y: 120, w: 100, h: 60 }];
  const pts = route({ from: { item: "c", side: "bottom" }, to: { item: "a", side: "bottom" } }, boxFor, extra);
  for (const b of extra) assert.ok(!crossesBox(pts, b), JSON.stringify(pts));
  assert.ok(Math.max(...pts.map((p) => p.y)) > 180);
});

test("over the top works the same way", () => {
  const pts = route({ from: { item: "c", side: "top" }, to: { item: "a", side: "top" } }, boxFor, obstacles);
  for (const b of Object.values(boxes)) assert.ok(!crossesBox(pts, b), JSON.stringify(pts));
  assert.ok(Math.min(...pts.map((p) => p.y)) < 0);
});

test("an automatic back edge that would run through the diamond goes round instead", () => {
  // Without obstacles: the old straight-back route runs through the diamond.
  const plain = route({ from: { item: "c" }, to: { item: "a" } }, boxFor);
  assert.ok(crossesBox(plain, boxes.d), "without obstacles it runs through the diamond");
  const pts = route({ from: { item: "c" }, to: { item: "a" } }, boxFor, obstacles);
  for (const b of Object.values(boxes)) assert.ok(!crossesBox(pts, b), JSON.stringify(pts));
  assert.equal(pts.sides[0], pts.sides[1]);
  assert.ok(["bottom", "top"].includes(pts.sides[0]));
  // A forward edge with nothing in its way keeps its plain route.
  const fwd = route({ from: { item: "a" }, to: { item: "d" } }, boxFor, obstacles);
  assert.deepEqual(fwd.sides, ["right", "left"]);
  assert.deepEqual(fwd, route({ from: { item: "a" }, to: { item: "d" } }, boxFor));
});

test("connectors between the same two items get different sides", () => {
  const s = spreadSides([
    ["f", { from: { item: "a" }, to: { item: "d" } }],
    ["b", { from: { item: "d" }, to: { item: "a" } }],
    ["third", { from: { item: "a" }, to: { item: "d" } }],
    ["other", { from: { item: "a" }, to: { item: "c" } }],
    ["fixed", { from: { item: "c", side: "bottom" }, to: { item: "d", side: "bottom" } }],
    ["after-fixed", { from: { item: "d" }, to: { item: "c" } }],
  ]);
  assert.equal(s.get("f"), undefined);
  assert.equal(s.get("b"), "bottom");
  assert.equal(s.get("third"), "top");
  assert.equal(s.has("other"), false);
  assert.equal(s.has("fixed"), false);
  // The pair already has an explicit bottom/bottom one: the automatic one keeps its own sides.
  assert.equal(s.has("after-fixed"), false);
  const two = spreadSides([
    ["x", { from: { item: "c", side: "bottom" }, to: { item: "a", side: "bottom" } }],
    ["y", { from: { item: "a" }, to: { item: "c" } }],
    ["z", { from: { item: "c" }, to: { item: "a" } }],
  ]);
  assert.equal(two.has("y"), false);
  assert.equal(two.get("z"), "top");
  // Routed, the two lines between a and d share no segment.
  const r1 = route({ from: { item: "a" }, to: { item: "d" } }, boxFor, obstacles);
  const r2 = route({ from: { item: "d", side: "bottom" }, to: { item: "a", side: "bottom" } }, boxFor, obstacles);
  const segs = (pts) => pts.slice(1).map((p, i) => JSON.stringify([pts[i], p].sort((m, n) => m.x - n.x || m.y - n.y)));
  assert.equal(segs(r1).filter((x) => segs(r2).includes(x)).length, 0);
});

test("detour beside: left to left runs out to the left of both", () => {
  const a = { x: 0, y: 0, dx: -1, dy: 0, box: { x: 0, y: -30, w: 100, h: 60 } };
  const b = { x: 50, y: 300, dx: -1, dy: 0, box: { x: 50, y: 270, w: 100, h: 60 } };
  const pts = detour(a, b, "left", [{ id: "m", x: -60, y: 120, w: 80, h: 60 }]);
  assert.ok(Math.min(...pts.map((p) => p.x)) < -60);
  assert.ok(!crossesBox(pts, { x: -60, y: 120, w: 80, h: 60 }));
});
