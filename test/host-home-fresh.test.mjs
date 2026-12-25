// The hosted home looks at the server again while it is shown (site/app/(app)/renders/fresh.mjs): what an agent made
// comes in, what was sent to the Trash from the page stays out, and an unchanged list stays the same list.
import test from "node:test";
import assert from "node:assert/strict";
import { freshList, lookIn } from "../site/app/(app)/renders/fresh.mjs";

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

// The look asks first for a stamp of the list (site/lib/supabase/host.mjs stamp), and only for the whole list when it is
// another: how many there are and when the newest changed.
import { hosted } from "./fake-supabase.mjs";
test("hosted: the stamp is another when a render is made, changed or deleted, the same when nothing happened", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host(), as = [ann.ctx.supabase, ann.ctx.user];
  const a = await ann.doc("Plan", "# Plan\n");
  const one = await h.stamp(...as);
  assert.equal(one.n, 1);
  assert.deepEqual(await h.stamp(...as), one, "nothing happened");
  await bob.make("doc", "Bob's");
  assert.deepEqual(await h.stamp(...as), one, "someone else's don't count");
  const b = await ann.make("doc", "By an agent");
  const two = await h.stamp(...as);
  assert.equal(two.n, 2);
  const tab = (await ann.call("GET", `/api/artifacts/${a}/doc/tabs/t1`)).body;
  await ann.call("PUT", `/api/artifacts/${a}/doc/tabs/t1`, { markdown: "# Plan\n\nMore.\n", base: tab.hash });
  const three = await h.stamp(...as);
  assert.equal(three.n, 2);
  assert.notEqual(three.at, two.at, "a change is a newer time");
  await ann.call("DELETE", `/api/artifacts/${b}`);
  assert.equal((await h.stamp(...as)).n, 1);
});

test("the home asks every 5 s while things change, and less often once nothing has for a while", () => {
  assert.deepEqual([0, 119e3, 121e3, 14 * 60e3, 16 * 60e3, 10 * 3600e3].map(lookIn), [5000, 5000, 10000, 10000, 20000, 20000]);
});
