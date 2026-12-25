// Two people in one table of a whiteboard, neither having the other's change yet: a row or a column added or deleted
// here leaves what the other typed, a cell's words land in the row they were typed in, and two in the same cell both
// stay or the page says so. The page is viewer/whiteboard.js on the fake DOM. Orders found by board-random.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, net, theirs, fire, key, at, shown, until, sleep, toasts, document, stage } from "./wb-page.mjs";

const page = await openBoard({
  v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["tb"],
  items: { tb: { kind: "table", page: "p1", x: 600, y: 0, w: 240, h: 108, rows: [["A", "B"], ["1", "2"], ["3", "4"]] } },
});
const open = () => [...document.querySelectorAll("*")].find((e) => e.contentEditable === "plaintext-only" && e.isConnected);
const rows = () => net.board.items.tb.rows;
const saved = async () => { await until(() => JSON.stringify(net.board.items) === JSON.stringify(shown().items)); await sleep(20); };
const plus = (which) => fire(document.querySelector(`.wb-tplus.${which}`), "click");
async function table(r) {
  theirs({ op: "item.update", id: "tb", set: { rows: r, h: 36 * r.length, w: 240, cols: r[0].map(() => 120) } });
  await page.refresh();
  await saved();
  fire(stage, "pointerdown", at(620, 10)); fire(stage, "pointerup", at(620, 10));
  await until(() => document.querySelector(".wb-tplus.row"));
}
const typeIn = (x, y, words) => { fire(stage, "dblclick", at(x, y)); const t = open(); assert.ok(t, "a cell is being typed in"); t.textContent = words; fire(t, "input"); };

test("+ under the table while somebody types in it: their words stay", async () => {
  await table([["A", "B"], ["1", "2"], ["3", "4"]]);
  theirs({ op: "table.cells", id: "tb", cells: { "1,1": "theirs" } });      // not read yet here
  plus("row");
  await saved();
  assert.deepEqual(rows(), [["A", "B"], ["1", "theirs"], ["3", "4"], ["", ""]]);
});

test("+ beside it, the same", async () => {
  await table([["A", "B"], ["1", "2"], ["3", "4"]]);
  theirs({ op: "table.cells", id: "tb", cells: { "2,0": "theirs" } });
  plus("col");
  await saved();
  assert.deepEqual(rows(), [["A", "B", ""], ["1", "2", ""], ["theirs", "4", ""]]);
});

test("words typed in a cell after a row came in above it, not read yet here, land in their own row", async () => {
  await table([["A", "B"], ["1", "2"], ["3", "4"]]);
  typeIn(620, 50, "1 mine");
  theirs({ op: "row.add", id: "tb", at: 1, cells: ["new", "row"] });
  fire(open(), "blur");
  await saved();
  assert.deepEqual(rows(), [["A", "B"], ["new", "row"], ["1 mine", "2"], ["3", "4"]]);
});

test("two in one cell: words added to it by both stay", async () => {
  await table([["A", "B"], ["one", "2"], ["3", "4"]]);
  typeIn(620, 50, "one mine");
  theirs({ op: "table.cells", id: "tb", cells: { "1,0": "theirs one" } });
  fire(open(), "blur");
  await saved();
  assert.deepEqual(rows()[1], ["theirs one mine", "2"]);
});

test("two in one cell, the same word made two others: the first stays and the second hears of it", async () => {
  await table([["A", "B"], ["one", "2"], ["3", "4"]]);
  typeIn(620, 50, "mine");
  theirs({ op: "table.cells", id: "tb", cells: { "1,0": "theirs" } });
  await page.refresh();
  fire(open(), "blur");
  await sleep(20);
  assert.deepEqual(rows()[1], ["theirs", "2"]);
  assert.ok(toasts().some((t) => /that cell were changed meanwhile to “theirs”; nothing was written/.test(t)), toasts().join(" | "));
  key("Escape");
});

test("an arrow deleted: the server hears which words this page showed on it, so newer ones that go with it are said (test/board-late-words.test.mjs)", async () => {
  theirs({ op: "item.add", id: "arr", item: { kind: "connector", page: "p1", from: { x: 100, y: 500 }, to: { x: 500, y: 500 }, label: "then" } });
  await page.refresh();
  await saved();
  fire(stage, "pointerdown", at(180, 500)); fire(stage, "pointerup", at(180, 500));
  key("Delete");
  await saved();
  assert.equal(net.board.items.arr, undefined);
  const last = net.posts.at(-1);
  assert.deepEqual((last.batches?.[0].ops || last.ops), [{ op: "item.remove", id: "arr", was: { label: "then" } }]);
});
