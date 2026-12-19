// What a walk by keyboard goes by (viewer/walk.js): reading order, the levels of an artboard's elements, and when a screen
// reader is told what.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inRows, kidsOf, firstLevel, placeOf, createSpeaker } from "../viewer/walk.js";

test("reading order: rows from the top, each from the left; a little out of line is still a row", () => {
  const box = (n, x, y, w = 100, h = 100) => ({ n, x, y, w, h });
  const order = (...list) => inRows(list).map((b) => b.n).join(" ");
  assert.equal(order(box("c", 300, 20), box("a", 0, 0), box("d", 0, 200), box("b", 150, -10)), "a b c d");
  assert.equal(order(box("low", 0, 60), box("top", 200, 0)), "top low", "more than half a screen lower is the next row");
  assert.equal(order(box("note", 120, 30, 50, 20), box("tall", 0, 0, 100, 800), box("under", 0, 900)), "tall note under");
  assert.equal(order(box("zero", 0, 0, 0, 0), box("same", 0, 0, 0, 0)), "zero same");
  assert.deepEqual(inRows([]), []);
  // Nothing is lost or said twice, whatever the boxes.
  for (let n = 0; n < 50; n++) {
    const list = Array.from({ length: 12 }, (_, i) => box(i, (i * 7919 * (n + 1)) % 900, (i * 104729 * (n + 3)) % 900, (i * 31 + n) % 300, (i * 17 + n) % 300));
    assert.equal(new Set(inRows(list)).size, 12);
  }
});

const el = (tag, role, run, kids = []) => ({ tag, role, run, kids });
const tree = [el("div", "Frame", [0], [
  el("h1", "Heading", [0, 0]),
  el("div", "Row", [0, 1], [el("button", "Button", [0, 1, 0]), el("p", "Text", [0, 1, 1])]),
  el("table", "Frame", [0, 2], [el("tbody", "Frame", [0, 2, 0], [el("tr", "Frame", [0, 2, 0, 0], [el("td", "Text", [0, 2, 0, 0, 0]), el("td", "Text", [0, 2, 0, 0, 1])]), el("tr", "Frame", [0, 2, 0, 1], [el("td", "Text", [0, 2, 0, 1, 0])])])]),
  el("svg", "Image", [0, 3], [el("path", "Shape", [0, 3, 0])]),
])];
const runs = (list) => list.map((n) => n.run.join("."));

test("levels: past a frame round everything, into rows, a table's cells, nothing in a drawing", () => {
  assert.deepEqual(runs(firstLevel(tree)), ["0.0", "0.1", "0.2", "0.3"]);
  assert.deepEqual(runs(kidsOf(tree[0].kids[2])), ["0.2.0.0.0", "0.2.0.0.1", "0.2.0.1.0"]);
  assert.deepEqual(kidsOf(tree[0].kids[3]), []);
  const at = placeOf(tree, [0, 1, 1]);
  assert.deepEqual([runs(at.list), at.parent.run], [["0.1.0", "0.1.1"], [0, 1]]);
  assert.equal(placeOf(tree, [0, 0]).parent, null, "the first level is under the artboard itself");
  assert.deepEqual(placeOf(tree, [0, 2, 0, 1, 0]).parent.run, [0, 2], "a cell is under its table");
  assert.equal(placeOf(tree, [9]), null);
  const one = [el("h1", "Heading", [0])];
  assert.deepEqual(runs(firstLevel(one)), ["0"], "one heading is not a wrapper");
});

function speaker() {
  const S = { now: null, busy: false, said: [], timers: [] };
  S.s = createSpeaker({ tell: () => S.now, say: (t) => S.said.push(t), quiet: () => S.busy, later: (fn) => { S.timers = [fn]; return fn; }, stop: (t) => { S.timers = S.timers.filter((x) => x !== t); } });
  S.rest = () => { const fn = S.timers.pop(); fn?.(); return S.said.splice(0).join(" | "); };
  S.set = (o) => { S.now = o && { key: "a", name: "Title", box: { x: 1.4, y: 2, w: 30, h: 40 }, nth: "1 of 3", ...S.now, ...o }; S.s.update(); return S; };
  return S;
}
test("read out: the whole of it once, then only what changed, and nothing when nothing did", () => {
  const S = speaker();
  assert.equal(S.set({}).rest(), "Title, 30 by 40, at 1, 2, 1 of 3");
  S.s.update();
  assert.equal(S.rest(), "");
  for (let x = 2; x < 9; x++) S.set({ box: { x, y: 2, w: 30, h: 40 } });
  assert.equal(S.rest(), "at 8, 2", "a run of moves is said once it rests");
  assert.equal(S.set({ box: { x: 8, y: 2, w: 60, h: 40 } }).rest(), "60 by 40");
  assert.equal(S.set({ key: "b", name: "Text" }).rest(), "Text, 60 by 40, at 8, 2, 1 of 3");
  assert.equal(S.set(null).rest(), "Nothing selected");
  assert.equal(S.set(null).rest(), "");
});
test("read out: an undo says what it did and then what it changed; another's edit only when it touches this; a drag waits", () => {
  const S = speaker();
  S.set({}).rest();
  S.s.note("Undid Move");
  S.set({ box: { x: 0, y: 0, w: 30, h: 40 } });
  assert.equal(S.rest(), "Undid Move. at 0, 0");
  S.s.note("Undid a change");
  assert.equal(S.rest(), "Undid a change");
  S.s.because("Changed by someone else");
  S.s.update();
  assert.equal(S.rest(), "", "something else of theirs: nothing is said");
  S.set({ box: { x: 5, y: 0, w: 30, h: 40 } });
  assert.equal(S.rest(), "Changed by someone else. at 5, 0");
  S.busy = true;
  S.set({ box: { x: 6, y: 0, w: 30, h: 40 } });
  assert.equal(S.rest(), "");
  S.busy = false;
  assert.equal(S.rest(), "at 6, 0");
});
