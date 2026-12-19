// Copied items put on a board (pasteOps, duplicatePageOps in viewer/board-ops.js): whatever the order they are stacked
// in, they land whole, hang on each other and not on the ones they were copied from.
import test from "node:test";
import assert from "node:assert/strict";
import { applyBoardOps, emptyBoard, ordered, pasteOps, duplicatePageOps } from "../viewer/board-ops.js";

const sticky = (x, more = {}) => ({ kind: "sticky", page: "p1", x, y: 0, w: 100, h: 100, text: "", ...more });
const section = (more = {}) => ({ kind: "section", page: "p1", x: 0, y: 0, w: 600, h: 600, ...more });
const board = (order, items) => ({ ...emptyBoard(), items, order });
const clip = (b, ids = ordered(b)) => ids.map((id) => ({ id, item: b.items[id] }));
const names = () => { let n = 0; return () => `n${++n}`; };
function paste(b, list, o = {}) {
  const r = pasteOps(b, list, { page: "p1", dx: 24, dy: 24, itemIdOf: names(), ...o });
  return { ...r, b: applyBoardOps(b, r.ops).board };
}

test("a connector sent to the back and a section brought to the front are copied with what hangs on them", () => {
  const b = board(["c", "a", "b", "sec"], { c: { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "b" } }, a: sticky(0, { parent: "sec", group: "g", locked: true }), b: sticky(200, { group: "g" }), sec: section() });
  const { b: after, ids } = paste(b, clip(b));
  const [c, a, z, sec] = ids.map((id) => after.items[id]);
  assert.deepEqual([c.from.item, c.to.item, a.parent, a.x, a.locked], [ids[1], ids[2], ids[3], 24, undefined]);
  assert.ok(a.group === z.group && a.group !== "g");
  assert.equal(sec.kind, "section");
  assert.deepEqual(ordered(after), [ids[3], "c", "a", "b", "sec", ids[0], ids[1], ids[2]]);
});

test("a section in a section keeps its place over it", () => {
  const b = board(["out", "in", "a"], { out: section(), in: section({ w: 300, h: 300, parent: "out" }), a: sticky(0, { parent: "in" }) });
  const { b: after, ids } = paste(b, clip(b));
  assert.deepEqual(ordered(after), [ids[0], ids[1], "out", "in", "a", ids[2]]);
  assert.deepEqual([after.items[ids[1]].parent, after.items[ids[2]].parent], [ids[0], ids[1]]);
});

test("a card to a page that isn't on this board is left out with its arrows, and the rest lands", () => {
  const b = board(["card", "a", "c", "loose"], { card: { kind: "pagecard", page: "p1", x: 0, y: 0, w: 240, h: 180, target: "elsewhere" }, a: sticky(300), c: { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "card" } }, loose: { kind: "connector", page: "p1", from: { item: "a" }, to: { x: 9, y: 9 } } });
  const { b: after, ids, left } = paste(emptyBoard(), clip(b));
  assert.deepEqual([left, ids.map((id) => after.items[id].kind)], [2, ["sticky", "connector"]]);
  assert.deepEqual(after.items[ids[1]].to, { x: 33, y: 33 });
  // The same for a page with such a card on it: it can be duplicated.
  const d = duplicatePageOps(b, "p1");
  const dup = applyBoardOps(b, d.ops).board;
  assert.deepEqual(Object.values(dup.items).filter((it) => it.page === d.page).map((it) => it.kind).sort(), ["connector", "sticky"]);
});
