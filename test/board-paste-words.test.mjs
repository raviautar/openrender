// Words pasted onto a board from outside, read as what they look like (viewer/board-ops.js pastedWords).
import { test } from "node:test";
import assert from "node:assert/strict";
import { pastedWords, TABLE_MAX } from "../viewer/board-ops.js";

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
