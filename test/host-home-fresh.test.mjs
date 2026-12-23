// The hosted home looks at the server again while it is shown (site/app/(app)/renders/fresh.mjs): what an agent made
// comes in, what was sent to the Trash from the page stays out, and an unchanged list stays the same list.
import test from "node:test";
import assert from "node:assert/strict";
import { freshList } from "../site/app/(app)/renders/fresh.mjs";

const r = (id, more = {}) => ({ id, type: "design", title: id, updatedAt: "2026-12-01T10:00:00Z", ...more });

test("a render an agent made comes in at the server's place, the cards that didn't change are the same objects", () => {
  const list = [r("a"), r("b")];
  const next = freshList(list, [r("new"), r("a"), r("b")], new Set());
  assert.deepEqual(next.map((x) => x.id), ["new", "a", "b"]);
  assert.equal(next[1], list[0]);
  assert.equal(next[2], list[1]);
});

test("nothing changed: the same list, so nothing on the page draws again", () => {
  const list = [r("a"), r("b")];
  assert.equal(freshList(list, [r("a"), r("b")], new Set()), list);
});

test("a render just sent to the Trash from the page stays out though the server still had it", () => {
  const list = [r("b")];
  assert.equal(freshList(list, [r("a"), r("b")], new Set(["a"])), list);
});

test("a change elsewhere comes in: a new name, a newer time, one deleted on another page", () => {
  const list = [r("a"), r("b"), r("c")];
  const next = freshList(list, [r("b", { title: "Renamed", updatedAt: "2026-12-01T11:00:00Z" }), r("a")], new Set());
  assert.deepEqual(next.map((x) => [x.id, x.title]), [["b", "Renamed"], ["a", "a"]]);
  assert.equal(next[1], list[0]);
});
