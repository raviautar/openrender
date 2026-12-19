// Comparing and merging texts (viewer/code-diff.js): the diff rebuilds both sides, a merge keeps both edits.
import test from "node:test";
import assert from "node:assert/strict";
import { diffLines, countChanges, hunks, unified, merge3 } from "../viewer/code-diff.js";

const side = (d, skip) => d.filter((l) => l.op !== skip).map((l) => l.text);
const T = (a) => a.map((l) => l + "\n").join("");

test("a diff gives back both texts, for random edits", () => {
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let k = 0; k < 400; k++) {
    const a = Array.from({ length: rnd(30) }, () => "l" + rnd(8)), b = [...a];
    for (let i = rnd(8); i > 0; i--) { const at = rnd(b.length + 1); if (rnd(2)) b.splice(at, rnd(3), "n" + rnd(8)); else b.splice(at, rnd(4)); }
    const d = diffLines(T(a), T(b));
    assert.deepEqual(side(d, "+"), a);
    assert.deepEqual(side(d, "-"), b);
    d.forEach((l) => { if (l.a) assert.equal(a[l.a - 1], l.text); if (l.b) assert.equal(b[l.b - 1], l.text); });
    const hs = hunks(d);
    assert.equal(hs.flatMap((h) => h.lines).filter((l) => l.op !== " ").length, d.filter((l) => l.op !== " ").length);
    for (let i = 1; i < hs.length; i++) assert.ok(hs[i].from >= hs[i - 1].to);
  }
});

test("counts, the smallest change, and the unified text", () => {
  assert.deepEqual(countChanges("a\nb\nc\n", "a\nx\nc\n"), { added: 1, removed: 1 });
  assert.deepEqual(countChanges("a\n", "a\n"), { added: 0, removed: 0 });
  assert.equal(unified("a\nb\nc\n", "a\nx\nc\n", { from: "one", to: "two" }), "--- one\n+++ two\n@@ -1,3 +1,3 @@\n a\n-b\n+x\n c\n");
  assert.equal(unified("a\n", "a\n"), "");
  const big = Array.from({ length: 6000 }, (_, i) => "line " + i);
  assert.deepEqual(countChanges(T(big), T([...big.slice(0, 3000), "new", ...big.slice(3000)])), { added: 1, removed: 0 });
});

test("two edits to different lines are put together; the same line is a conflict", () => {
  const base = "one\ntwo\nthree\nfour\nfive\n";
  assert.deepEqual(merge3(base, base.replace("one", "ONE"), base.replace("five", "FIVE")), { text: "ONE\ntwo\nthree\nfour\nFIVE\n" });
  assert.deepEqual(merge3(base, base.replace("three\n", ""), base + "six\n"), { text: "one\ntwo\nfour\nfive\nsix\n" });
  assert.deepEqual(merge3(base, base.replace("two", "2"), base.replace("two", "deux")), { conflict: true });
  assert.deepEqual(merge3(base, base.replace("two", "2"), base.replace("two", "2")), { text: base.replace("two", "2") });
  assert.deepEqual(merge3(base, base, "x"), { text: "x" });
  assert.deepEqual(merge3(base, "x", base), { text: "x" });
});

test("a merge of random edits far apart keeps both", () => {
  const base = Array.from({ length: 40 }, (_, i) => "l" + i);
  for (let i = 0; i < 15; i++) for (let j = 22; j < 38; j++) {
    const mine = [...base], theirs = [...base];
    mine.splice(i, 2, "mine"); theirs.splice(j, 1, "theirs", "more");
    const r = merge3(T(base), T(mine), T(theirs));
    const want = [...base]; want.splice(j, 1, "theirs", "more"); want.splice(i, 2, "mine");
    assert.equal(r.text, T(want));
  }
});
