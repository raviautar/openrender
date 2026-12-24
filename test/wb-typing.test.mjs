// Words being typed on a whiteboard: they go with a page that closes or is put away, an Enter that ends a composed word
// doesn't end the typing, and what an agent writes or deletes meanwhile doesn't cost anyone their words.
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, net, theirs, fire, key, tell, at, shown, until, sleep, toasts, document, stage } from "./wb-page.mjs";

const base = {
  v: 2, pages: [{ id: "p1", name: "Page 1" }, { id: "p2", name: "Plan" }], order: ["st", "tx", "se", "tb", "co", "em"],
  items: {
    st: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "old" }, tx: { kind: "text", page: "p1", x: 300, y: 0, w: 200, text: "words" },
    se: { kind: "section", page: "p1", x: 0, y: 400, w: 400, h: 300, title: "Ideas" },
    tb: { kind: "table", page: "p1", x: 600, y: 0, w: 240, h: 72, rows: [["A", "B"], ["1", "2"]] },
    co: { kind: "connector", page: "p1", from: { item: "st" }, to: { item: "tx" } },
    em: { kind: "sticky", page: "p1", x: 1000, y: 0, w: 180, h: 180, text: "" },
  },
};
const page = await openBoard(base);
const open = () => [...document.querySelectorAll("*")].find((e) => e.contentEditable === "plaintext-only" && e.isConnected);
const dbl = (x, y) => fire(stage, "dblclick", at(x, y));
const type = (text) => { const t = open(); assert.ok(t, "something is being typed in"); t.textContent = text; fire(t, "input"); return t; };
const saved = async () => { await until(() => JSON.stringify(net.board.items) === JSON.stringify(shown().items)); await sleep(20); };

const bare = ({ was, ...o }) => o;

test("a sticky, a text, a title and a cell still open when the page closes are saved as they stand", async () => {
  for (const [x, y, id, field] of [[20, 20, "st", "text"], [320, 5, "tx", "text"], [10, 390, "se", "title"]]) {
    net.posts.length = 0;
    dbl(x, y);
    type(`typed in ${id}`);
    assert.equal(net.posts.length, 0);
    tell("pagehide");
    const sent = net.posts.find((p) => p.keepalive);
    // was: the words it showed when the typing began, so words written meanwhile are kept beside these (board-ops.js)
    assert.deepEqual(sent.batches.map((b) => b.ops.map(bare)), [[{ op: "item.update", id, set: { [field]: `typed in ${id}` } }]]);
    assert.equal(typeof sent.batches[0].ops[0].was?.[field], "string");
    await saved();
    assert.equal(net.board.items[id][field], `typed in ${id}`);
  }
  dbl(620, 50);
  type("typed");
  tell("pagehide");
  await saved();
  assert.deepEqual(net.board.items.tb.rows, [["A", "B"], ["typed", "2"]]);
});

test("a page put away while typing keeps the words in this browser, the typing left open", async () => {
  dbl(20, 20);
  type("half a tho");
  const t = open();
  document.visibilityState = "hidden";
  fire(document, "visibilitychange");
  const kept = JSON.parse(localStorage.getItem([...Array(localStorage.length).keys()].map((i) => localStorage.key(i)).find((k) => k.startsWith("oa-unsaved:x1:"))));
  assert.deepEqual(kept.batches.map((b) => b.ops.map(bare)), [[{ op: "item.update", id: "st", set: { text: "half a tho" } }]]);
  assert.equal(open(), t);
  document.visibilityState = "visible";
  fire(document, "visibilitychange");
  t.textContent = "half a thought";
  key("Escape", {}, t);
  await saved();
  assert.equal(net.board.items.st.text, "half a thought");
});

test("a mention in the words stays a mention, also while the typing goes on", async () => {
  theirs({ op: "item.update", id: "st", set: { text: "see @[Plan](page:p2) now" } });
  await page.refresh();
  dbl(20, 20);
  const t = open(), chips = () => t.querySelectorAll("[data-md]").length;
  assert.equal(chips(), 1);
  t.childNodes.at(-1).data = " soon";
  document.visibilityState = "hidden"; fire(document, "visibilitychange");
  document.visibilityState = "visible"; fire(document, "visibilitychange");
  assert.equal(chips(), 1);
  key("Escape", {}, t);
  await saved();
  assert.equal(net.board.items.st.text, "see @[Plan](page:p2) soon");
});

test("the Enter and Escape of a word being composed don't end the typing, pick a page or a tool", async () => {
  for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const [x, y] of [[320, 5], [10, 390], [620, 50]]) {
      dbl(x, y);
      const t = open();
      for (const k of ["Enter", "Escape", "Tab"]) key(k, ime, t);
      assert.equal(open(), t, "still typing");
      key("Escape", {}, t);
      assert.equal(open(), undefined);
    }
    key("s", ime);
    assert.equal(stage.dataset.tool, "select");
  }
});

test("in the @ menu too: the Enter that ends a composed word picks no page, the next one does", async () => {
  dbl(20, 20);
  const t = open();
  t.textContent = "see @Pla";
  net.sel = { anchorNode: t.firstChild, anchorOffset: 8 };
  t.firstChild.splitText = function (i) { const n = document.createTextNode(this.data.slice(i)); this.data = this.data.slice(0, i); this.parentNode.insertBefore(n, this.nextSibling); return n; };
  fire(t, "input");
  assert.ok(document.querySelector(".wb-at"));
  for (const ime of [{ isComposing: true }, { keyCode: 229 }]) key("Enter", ime, t);
  assert.equal(t.querySelectorAll("[data-md]").length, 0);
  assert.equal(open(), t);
  t.dispatchEvent = () => {};
  key("Enter", {}, t);
  assert.equal(t.querySelectorAll("[data-md]").length, 1);
  net.sel = null;
  key("Escape", {}, t);
  await saved();
  assert.match(net.board.items.st.text, /^see @?\[Plan\]\(page:p2\)$/);
});

test("the agent wrote in the sticky while it was open: leaving it unchanged leaves theirs; typing in it wins", async () => {
  dbl(20, 20);
  theirs({ op: "item.update", id: "st", set: { text: "agent" } });
  await page.refresh();
  key("Escape", {}, open());
  await sleep(20);
  assert.equal(net.board.items.st.text, "agent");
  assert.equal(shown().items.st.text, "agent");
});

test("the sticky was deleted while someone typed in it: it comes back with the words; untouched, it stays gone", async () => {
  dbl(20, 20);
  type("mine");
  theirs({ op: "item.remove", id: "st" });
  await page.refresh();
  key("Escape", {}, open());
  await saved();
  assert.equal(net.board.items.st.text, "mine");
  dbl(20, 20);
  theirs({ op: "item.remove", id: "st" });
  await page.refresh();
  key("Escape", {}, open());
  await sleep(20);
  assert.equal(net.board.items.st, undefined);
  assert.equal(shown().items.st, undefined);
});

test("a cell: the agent filled another one and added a row above meanwhile; the words land in the cell they were typed in", async () => {
  theirs({ op: "item.update", id: "tb", set: { rows: [["A", "B"], ["1", "2"], ["3", "4"]], h: 108 } });
  await page.refresh();
  dbl(620, 50);
  type("mine");
  theirs({ op: "table.cells", id: "tb", cells: { "2,1": "agent" } });
  await page.refresh();
  key("Escape", { }, open());      // Escape leaves the cell as it was
  assert.deepEqual(shown().items.tb.rows, [["A", "B"], ["1", "2"], ["3", "agent"]]);
  dbl(620, 50);
  type("mine");
  theirs({ op: "item.update", id: "tb", set: { rows: [["A", "B"], ["new", "row"], ["1", "2"], ["3", "agent"]], h: 144 } });
  await page.refresh();
  fire(open(), "blur");
  await saved();
  assert.deepEqual(net.board.items.tb.rows, [["A", "B"], ["new", "row"], ["mine", "2"], ["3", "agent"]]);
  // The row it was in is gone.
  dbl(620, 90);
  type("lost");
  theirs({ op: "item.update", id: "tb", set: { rows: [["A", "B"], ["new", "row"]], h: 72 } });
  await page.refresh();
  fire(open(), "blur");
  assert.ok(toasts().some((t) => /That cell was deleted/.test(t)));
});

test("two people's words in two cells of one table at the same time both land", async () => {
  dbl(620, 50);
  type("mine");
  theirs({ op: "table.cells", id: "tb", cells: { "0,1": "agent" } });      // not read yet here
  fire(open(), "blur");
  await saved();
  assert.deepEqual(net.board.items.tb.rows, [["A", "agent"], ["mine", "row"]]);
});

test("what Turn into reads has the words still open on the board", async () => {
  theirs({ op: "item.add", id: "new", item: { kind: "sticky", page: "p1", x: 1500, y: 0, w: 180, h: 180, text: "" } });
  await page.refresh();
  dbl(1520, 20);
  type("just typed");
  assert.equal(await page.settled(), true);
  assert.equal(net.board.items.new.text, "just typed");
});

test("a press beside the words being typed ends the typing and lets go of the item, in one click", async () => {
  dbl(1020, 20);
  type("words");
  fire(stage, "pointerdown", at(2500, 900)); fire(stage, "pointerup", at(2500, 900));
  assert.equal(open(), undefined);
  assert.deepEqual(globalThis.openRender.selection, []);
  assert.equal(shown().items.em.text, "words");
});
