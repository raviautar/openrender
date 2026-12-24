// A table row moved (Cmd+Shift+Up or Down) while an agent changes a cell: the change goes with its row, either way the
// two are merged, no row twice; Undo of the move after it keeps the change and no row twice. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { merge3, revert } from "../viewer/doc-merge.js";

const T = (rows) => "Intro line\n\n| Fruit | Qty |\n| --- | --- |\n" + rows.map((r) => `| ${r[0]} | ${r[1]} |`).join("\n") + "\n\nLast line\n";
const rowsOf = (md) => md.split("\n").filter((l) => l.startsWith("|") && !l.includes("---")).slice(1).map((l) => l.replace(/\s+/g, " "));
const base = T([["Apple", "1"], ["Pear", "2"], ["Plum", "3"], ["Fig", "4"]]);
const moved = T([["Apple", "1"], ["Plum", "3"], ["Pear", "2"], ["Fig", "4"]]);

for (const [who, agent, want] of [["the moved row", T([["Apple", "1"], ["Pear", "20"], ["Plum", "3"], ["Fig", "4"]]), "| Pear | 20 |"], ["the row it moved past", T([["Apple", "1"], ["Pear", "2"], ["Plum", "30"], ["Fig", "4"]]), "| Plum | 30 |"]]) {
  test(`an agent's change in ${who} while the row moved: kept, each row once`, () => {
    for (const [mine, theirs] of [[moved, agent], [agent, moved]]) {
      const r = rowsOf(serializeDoc(merge3(parseDoc(base), parseDoc(mine), parseDoc(theirs)).blocks));
      assert.equal(r.length, 4, r.join(" / "));
      assert.ok(r.includes(want), r.join(" / "));
      assert.equal(new Set(r.map((x) => x.split("|")[1])).size, 4, r.join(" / "));
    }
  });
}

test("Undo of the move after the agent's change: the change stays, no row twice", () => {
  const before = parseDoc(base), after = parseDoc(moved), now = parseDoc(T([["Apple", "1"], ["Plum", "30"], ["Pear", "2"], ["Fig", "4"]]));
  for (const L of [after, now]) L.forEach((x, i) => (x.id = before[i].id = before[i].id || "b" + i));
  const r = rowsOf(serializeDoc(revert(before, after, now).blocks));
  assert.equal(r.length, 4, r.join(" / "));
  assert.ok(r.includes("| Plum | 30 |"), r.join(" / "));
});
