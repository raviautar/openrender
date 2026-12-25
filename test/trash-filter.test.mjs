// The hosted Trash at a few hundred: a name filter and the kind chips, on the page (site/app/(app)/trash/trash-filter.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterTrash, kindsOf, kindsOn, nothingLine, toggleKind } from "../site/app/(app)/trash/trash-filter.mjs";

const TRASH = [
  { id: "t1", type: "slides", title: "Spring menu launch" },
  { id: "t2", type: "doc", title: "Rye starter notes" },
  { id: "t3", type: "sheet", title: "Rye flour prices" },
  { id: "t4", type: "doc", title: "" },
  { id: "t5", type: "design", title: "Café sign" },
  { id: "t6", type: "data", title: "Weekly sales" },
];
const ids = (list) => list.map((r) => r.id);

test("trash filter: every word typed in the name, case and accents aside; nothing typed is all", () => {
  assert.deepEqual(ids(filterTrash(TRASH)), ids(TRASH));
  assert.deepEqual(ids(filterTrash(TRASH, { q: "  " })), ids(TRASH));
  assert.deepEqual(ids(filterTrash(TRASH, { q: "rye" })), ["t2", "t3"]);
  assert.deepEqual(ids(filterTrash(TRASH, { q: "RYE flour" })), ["t3"], "every word");
  assert.deepEqual(ids(filterTrash(TRASH, { q: "cafe" })), ["t5"], "without the accent");
  assert.deepEqual(ids(filterTrash(TRASH, { q: "café" })), ["t5"]);
  assert.deepEqual(ids(filterTrash(TRASH, { q: "fl pri" })), ["t3"], "the start of a word is enough");
  assert.deepEqual(ids(filterTrash(TRASH, { q: "zebra" })), []);
});

test("trash filter: a kind's name finds an untitled one; dashboards are found as dashboard", () => {
  assert.deepEqual(ids(filterTrash(TRASH, { q: "doc" })), ["t2", "t4"]);
  assert.deepEqual(ids(filterTrash(TRASH, { q: "dashboard" })), ["t6"]);
});

test("trash filter: the kinds picked, several at once, with the words; a kind no longer there hides nothing", () => {
  assert.deepEqual(kindsOf(TRASH), ["doc", "slides", "sheet", "design", "data"]);
  assert.deepEqual(ids(filterTrash(TRASH, { types: ["doc"] })), ["t2", "t4"]);
  assert.deepEqual(ids(filterTrash(TRASH, { types: ["doc", "sheet"] })), ["t2", "t3", "t4"]);
  assert.deepEqual(ids(filterTrash(TRASH, { types: ["sheet"], q: "rye" })), ["t3"]);
  assert.deepEqual(kindsOn(["whiteboard", "doc"], TRASH), ["doc"]);
  assert.deepEqual(ids(filterTrash(TRASH, { types: ["whiteboard"] })), ids(TRASH), "the last whiteboard went: the chip filters nothing");
  assert.deepEqual(toggleKind(toggleKind([], "doc"), "sheet"), ["doc", "sheet"]);
  assert.deepEqual(toggleKind(["doc", "sheet"], "doc"), ["sheet"]);
});

test("trash filter: what the empty list says", () => {
  assert.equal(nothingLine(TRASH, { q: "zebra" }), "Nothing in the Trash matches “zebra”");
  assert.equal(nothingLine(TRASH, { q: "zebra", types: ["sheet"] }), "No sheets in the Trash match “zebra”");
  assert.equal(nothingLine(TRASH, { q: "zebra", types: ["sheet", "slides", "doc"] }), "No docs, slides or sheets in the Trash match “zebra”");
  assert.equal(nothingLine(TRASH, { types: ["data"] }), "No dashboards in the Trash");
  assert.equal(nothingLine(TRASH, {}), "Nothing in the Trash");
});
