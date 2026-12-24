// An animation's things copied and pasted (viewer/motion-edit.js copyElements, pasteElements): what a group holds
// comes along with new ids, a paste where the copied one is sits a little down and right, into another scene as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyElements, pasteElements } from "../viewer/motion-edit.js";
import { checkMotion, applyOps } from "../viewer/motion-ops.js";

const m = checkMotion({ size: [1000, 500], fps: 25, scenes: [
  { id: "a", length: 3, elements: [{ id: "g", type: "group", x: 10, y: 10 }, { id: "k", type: "shape", parent: "g" }, { id: "t", type: "text", text: "Hi", x: 100, y: 50 }] },
  { id: "b", length: 2, elements: [] }] });

test("a group copied comes with what it holds, new ids, nudged where the copy is", () => {
  const c = copyElements(m, "g");
  assert.deepEqual(c.items.map((e) => e.id), ["g", "k"]);
  const p = pasteElements(m, c, "a"), n = applyOps(m, p.ops).motion, els = n.scenes[0].elements;
  assert.equal(els.length, 5);
  const g2 = els.find((e) => e.id === p.id), k2 = els.find((e) => e.parent === p.id);
  assert.notEqual(p.id, "g");
  assert.ok(k2 && k2.id !== "k", "what it holds is copied, held by the copy");
  assert.equal(g2.x, 25, "a little down and right");
  assert.equal(els.find((e) => e.id === "g").x, 10, "the first stays");
});

test("pasted into another scene, as it was; in a group copied alone, it comes out of it", () => {
  const p = pasteElements(m, copyElements(m, "t"), "b"), t2 = applyOps(m, p.ops).motion.scenes[1].elements[0];
  assert.deepEqual([t2.text, t2.x, t2.y], ["Hi", 100, 50]);
  const k = pasteElements(m, copyElements(m, "k"), "a"), k2 = applyOps(m, k.ops).motion.scenes[0].elements.find((e) => e.id === k.id);
  assert.equal(k2.parent, undefined);
});
