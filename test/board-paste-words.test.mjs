// Words pasted onto a board from outside, read as what they look like (viewer/board-ops.js pastedWords).
import { test } from "node:test";
import assert from "node:assert/strict";
import { pastedWords, TABLE_MAX, applyBoardOps } from "../viewer/board-ops.js";
import { undoOf } from "../viewer/board-undo.js";

test("a few lines are one text, a list a sticky an item, tab-split cells a table", () => {
  assert.deepEqual(pastedWords("Fresh rye\nbaked at dawn\n"), { kind: "text", text: "Fresh rye\nbaked at dawn" });
  assert.deepEqual(pastedWords("\n- Rye\n* Spelt\n• Oat\n"), { kind: "list", items: ["Rye", "Spelt", "Oat"] });
  assert.deepEqual(pastedWords("1. Knead\n2) Prove\n3. Bake"), { kind: "list", items: ["Knead", "Prove", "Bake"] });
  assert.deepEqual(pastedWords("Loaf\tCount\nRye\t12\nSpelt"), { kind: "table", rows: [["Loaf", "Count"], ["Rye", "12"], ["Spelt", ""]] });
  assert.equal(pastedWords("- one line with a dash").kind, "text", "one line with a mark is words, not a list");
  assert.equal(pastedWords("- Rye\nand more").kind, "text", "a list only when every line is an item");
  assert.equal(pastedWords("   \n "), null);
  const big = pastedWords(Array.from({ length: 150 }, (_, i) => `${i}\t${"x".repeat(300)}`).join("\n"));
  assert.equal(big.rows.length, TABLE_MAX.rows);
  assert.ok(big.rows.every((r) => r.every((c) => c.length <= TABLE_MAX.cell)));
});

test("words pasted into a section an agent took away meanwhile come in all the same, in no section, and say so", () => {
  const board = applyBoardOps({ v: 2, pages: [{ id: "p1", name: "Page 1" }], items: {}, order: [] }, [{ op: "item.add", id: "sec", item: { kind: "section", x: 0, y: 0, w: 600, h: 400, title: "Grains" } }, { op: "item.add", id: "n", item: { kind: "sticky", x: 900, y: 0, w: 180, h: 180, text: "Not a section" } }]).board;
  const gone = applyBoardOps(board, [{ op: "item.remove", id: "sec" }]).board;
  const paste = ["Oats", "Barley"].map((text, k) => ({ op: "item.add", id: `w${k}`, item: { kind: "sticky", x: 40 + k * 200, y: 40, w: 180, h: 180, text, parent: "sec" } }));
  assert.throws(() => applyBoardOps(gone, paste), /sec/, "a writer that has seen the board as it is now still can't name a section that isn't there");
  const { board: after, results } = applyBoardOps(gone, paste, { stale: true });
  assert.deepEqual(["w0", "w1"].map((k) => [after.items[k]?.text, after.items[k]?.parent]), [["Oats", undefined], ["Barley", undefined]]);
  assert.match(results[0].note, /section it was put in was deleted meanwhile/);
  // Undo, as the page made it (the section still there on the page), takes the words away all the same.
  const undo = undoOf(board, applyBoardOps(board, paste).board);
  const back = applyBoardOps(after, [undo]).board;
  assert.deepEqual(["w0", "w1"].map((k) => back.items[k]), [undefined, undefined]);
  assert.equal(back.items.n.text, "Not a section");
  assert.throws(() => applyBoardOps(board, [{ op: "item.add", id: "x", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Hi", parent: "n" } }]), /is not a section/, "an item that isn't a section still can't hold one");
});
