// Cells copied from a sheet (tab-separated) or a web page's table, pasted into a table's cell, go a cell each from that
// cell on, with rows and columns put in where they run past the table, as one Undo step. A table with its header off
// moves its first row like any other. A row an agent takes out while the caret is in it leaves the caret in the row
// above, not in the row that moved up into its place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire } from "./doc-dom.mjs";
import { parseDoc, plainRuns } from "../viewer/doc-md.js";

const paste = (d, plain, html = "") => fire(d.root, "paste", { clipboardData: { getData: (k) => (k === "text/plain" ? plain : k === "text/html" ? html : ""), files: [] } });
const grid = (d, i = 0) => d.E.blocks[i].rows.map((r) => r.map((c) => plainRuns(c)));
const TABLE = "| Item | Qty |\n| --- | --- |\n| Pears | 3 |\n| Figs | 5 |\n";

test("tab-separated cells pasted into a cell spread over the cells, the table growing where they run past it", () => {
  const d = openDoc(TABLE);
  d.E.caret(d.E.blocks[0].id, 0, [1, 1]);
  paste(d, "7\tcrate\n9\tbox\n4\tbag\n");
  assert.deepEqual(grid(d), [["Item", "Qty", ""], ["Pears", "7", "crate"], ["Figs", "9", "box"], ["", "4", "bag"]]);
  assert.deepEqual(d.E.getSel().a.cell, [3, 2]);
  // One Undo takes all of it back.
  d.E.undo();
  assert.deepEqual(grid(d), [["Item", "Qty"], ["Pears", "3"], ["Figs", "5"]]);
  // Saved and read again, the same cells.
  d.E.redo();
  assert.deepEqual(parseDoc(d.md())[0].rows.map((r) => r.map((c) => plainRuns(c))), grid(d));
});

// (A web page's table pasted into a cell: in doc-paste-html-browser, as this page has no DOMParser.)
test("words without a tab pasted into a cell stay in that cell", () => {
  const e = openDoc(TABLE);
  e.E.caret(e.E.blocks[0].id, 5, [1, 0]);
  paste(e, " ripe\nand sweet");
  assert.deepEqual(grid(e)[1], ["Pears ripe and sweet", "3"]);
});

test("with the header off the first row moves down and back; with it on it stays on top", () => {
  const d = openDoc("| Ann | 4 |\n| --- | --- |\n| Bo | 2 |\n\n{header=off}\n");
  assert.equal(d.E.blocks[0].header, false);
  assert.ok(d.E.moveBy(d.E.blocks[0].id, 1, [0, 0]));
  assert.deepEqual(grid(d), [["Bo", "2"], ["Ann", "4"]]);
  assert.ok(d.E.moveBy(d.E.blocks[0].id, -1, [1, 0]));
  assert.deepEqual(grid(d), [["Ann", "4"], ["Bo", "2"]]);
  const h = openDoc(TABLE);
  assert.ok(!h.E.moveBy(h.E.blocks[0].id, 1, [0, 0]));
  assert.ok(!h.E.moveBy(h.E.blocks[0].id, -1, [1, 0]));
});

test("an agent takes out the row the caret is in: the caret goes to the end of the cell above, not into the next row", () => {
  const d = openDoc(TABLE);
  d.E.caret(d.E.blocks[0].id, 2, [1, 0]);
  const same = (md, x) => parseDoc(md).map((b, i) => ({ ...b, id: x.E.blocks[i].id }));
  d.E.replaceKeepingCaret(same("| Item | Qty |\n| --- | --- |\n| Figs | 5 |\n", d));
  const s = d.E.getSel();
  assert.deepEqual(s.a.cell, [0, 0]);
  assert.equal(s.a.off, "Item".length);
  // A row put in above still carries the caret down with its row.
  const e = openDoc(TABLE);
  e.E.caret(e.E.blocks[0].id, 2, [2, 0]);
  e.E.replaceKeepingCaret(same("| Item | Qty |\n| --- | --- |\n| Kiwi | 1 |\n| Pears | 3 |\n| Figs | 5 |\n", e));
  assert.deepEqual(e.E.getSel().a.cell, [3, 0]);
});
