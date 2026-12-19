// Votes on a whiteboard (viewer/votes.js): what a sticker counts for, whose it is, the totals on the board, the list
// under the ··· menu, and what an agent reads.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openBoard, document, theirs, sleep, until, fire, net } from "./wb-page.mjs";
import { votesOn, totalText, byText, itemName } from "../viewer/votes.js";
import { makeBoardTools } from "../mcp/board-tools.mjs";

const st = (name, x, y, more = {}) => ({ kind: "sticker", page: "p1", name, x, y, size: 40, ...more });
const board = () => ({
  v: 2, pages: [{ id: "p1", name: "Ideas" }, { id: "p2", name: "Later" }],
  items: {
    sec: { kind: "section", page: "p1", x: -100, y: -100, w: 1400, h: 600, title: "Options" },
    a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "Ship the **app**".replaceAll("*", "") },
    b: { kind: "sticky", page: "p1", x: 300, y: 0, w: 180, h: 180, text: "Write the guide" },
    c: { kind: "shape", page: "p1", x: 600, y: 0, w: 200, h: 100, text: "" },
    d: { kind: "sticky", page: "p1", x: 900, y: 0, w: 180, h: 180, text: "Nobody likes this" },
    s1: st("thumbs-up", 10, 10),
    s2: st("me", 310, 10, { initial: "R", author: "Ravi" }), s3: st("heart", 350, 10), s4: st("thumbs-down", 400, 10),
    s5: st("star", 470, 60),                       // its middle is 10 over the edge of b: still on it
    s6: st("question", 620, 10),                   // a remark, not a vote
    s7: st("cross", 910, 10),
    s8: st("heart", 600, 300),                     // on the section only: on nothing
    s9: { ...st("heart", 0, 0), page: "p2" },
  },
  order: ["sec", "a", "b", "c", "d", "s1", "s2", "s3", "s4", "s5", "s6", "s7", "s8", "s9"],
});

test("a sticker votes for the item under its middle; the list has the most votes first", () => {
  const list = votesOn(board(), "p1");
  assert.deepEqual(list.map((v) => [v.id, v.votes, v.against]), [["b", 3, 1], ["a", 1, 0], ["d", 0, 1]]);
  assert.deepEqual(list.map(totalText), ["3 votes, 1 against", "1 vote", "1 against"]);
  assert.equal(byText(list[0]), "1 dot, 1 heart, 1 star, 1 thumbs down");
  assert.deepEqual(votesOn(board(), "p2"), [], "a sticker on an empty page votes for nothing");
});

test("of two items on top of each other, the one in front has the vote, and equal votes keep the board's order", () => {
  const b = board();
  b.items.top = { kind: "image", page: "p1", x: 0, y: 0, w: 100, h: 100, src: "assets/x.png", alt: "Logo" };
  b.order.splice(2, 0, "top");
  b.items.s10 = st("check", 600, 20);
  assert.deepEqual(votesOn(b, "p1").map((v) => v.id), ["b", "top", "c", "d"]);
  assert.deepEqual(["top", "c", "a"].map((id) => itemName(b.items[id])), ["Logo", "Shape", "Ship the app"]);
});

test("the board shows a total where there are two stickers or more, and it follows the votes; a press lists them", async () => {
  const page = await openBoard(board());
  const totals = () => document.querySelectorAll("#labels .wb-votes");
  await until(() => totals().length);
  assert.deepEqual(totals().map((t) => [t.textContent, t.getAttribute("aria-label")]), [["3 · 1 against", "3 votes, 1 against. Show every item by votes"]]);
  const was = totals()[0].style.transform;
  globalThis.openRender.setView(1, 40, 40);
  assert.notEqual(totals()[0].style.transform, was, "it moves with the board");
  assert.match(totals()[0].style.transform, /^translate\(520px, 220px\)/);
  globalThis.openRender.setView(0.1, 0, 0);
  assert.equal(totals()[0].hidden, true, "too far out");
  globalThis.openRender.setView(1, 40, 40);

  assert.deepEqual(page.voteRows().map((r) => [r.label, r.badge]), [["Write the guide", "3 votes, 1 against"], ["Ship the app", "1 vote"], ["Nobody likes this", "1 against"]]);
  fire(totals()[0], "click");
  assert.equal(document.querySelectorAll(".menu .label.two").length, 3);
  fire(document.querySelectorAll(".menu button")[1], "click");
  await sleep();
  assert.deepEqual(globalThis.openRender.selection, ["a"], "a row shows its item");

  theirs({ op: "item.add", id: "n1", item: st("heart", 60, 60) }, { op: "item.remove", id: "s2" }, { op: "item.remove", id: "s3" }, { op: "item.remove", id: "s4" });
  await page.refresh();
  assert.deepEqual(totals().map((t) => t.textContent), ["2"], "one vote left on the second: no total");
  assert.equal(page.voteRows()[0].label, "Ship the app");
});

test("an agent reads the votes with the board, and nothing about them when there are none", async () => {
  const tools = makeBoardTools({ artifactLink: () => "x", agent: () => "A", ToolError: Error, client: { call: async (_m, url) => (url.split("?")[0].endsWith("/board") ? { board: net.board } : url.endsWith("/versions") ? [] : { id: "x1", type: "whiteboard", title: "T" }) } });
  net.board = board();
  const read = async (page) => JSON.parse(await tools.handlers.get_whiteboard({ id: "x1", page }));
  assert.deepEqual((await read("p1")).votes[0], { id: "b", what: "Write the guide", votes: 3, against: 1, stickers: "1 dot, 1 heart, 1 star, 1 thumbs down" });
  assert.equal("votes" in (await read("p2")), false);
});
