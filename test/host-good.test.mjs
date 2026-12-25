// Deleting for good on the hosted site, which can't be undone: only what the Trash page showed (a render put back in the
// Trash since, under the same id, stays), only the person's own, and a failure halfway is told as it is. The database
// is the small in-memory stand-in (test/fake-supabase.mjs); supabase/tests run the real one.

import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { purgeRow } from "../site/lib/supabase/host.mjs";
import { afterGood } from "../site/app/(app)/renders/picks.mjs";
import { writePng } from "../lib/png.mjs";

const tick = () => new Promise((r) => setTimeout(r, 5));
const HEX = "ab".repeat(16);
// A render with a picture of its own, so it has files in storage.
async function withPicture(p, title) {
  const id = await p.make("doc", title);
  const put = await p.call("PUT", `/api/artifacts/${id}/files/assets/${HEX}.png`, writePng(Buffer.alloc(64, 200), 4, 4));
  assert.ok(put.status < 300, JSON.stringify(put.body));
  return id;
}
const justAfter = (iso) => new Date(Date.parse(iso) + 1).toISOString();   // what the purge route makes of the time shown

test("for good goes only for the time the page showed: restored and deleted again since, it stays", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host(), as = [ann.ctx.supabase, ann.ctx.user];
  const id = await ann.make("doc", "Plan");
  await h.remove(...as, id);
  const [shown] = await h.trashed(...as);
  // when it was last edited comes along, so two of one name are told apart in the Trash
  assert.equal(shown.editedAt, w.row(id).updated_at);
  assert.ok(Date.parse(shown.editedAt) <= Date.parse(shown.deletedAt));
  await tick();
  await h.restore(...as, id);
  await tick();
  await h.remove(...as, id);          // another tab, or an agent: in the Trash again, same id, a newer time
  await assert.rejects(h.purge(...as, id, { trashedOnly: true, before: justAfter(shown.deletedAt) }), /no artifact/);
  assert.ok(w.row(id), "it stays");
  assert.equal((await h.trashed(...as)).length, 1);
  const [now] = await h.trashed(...as);
  await h.purge(...as, id, { trashedOnly: true, before: justAfter(now.deletedAt) });
  assert.equal(w.row(id), undefined, "the one shown now goes");
});

test("only her own: someone else's ids, odd ids, a render not in the Trash, all refused and untouched", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host();
  const hers = await withPicture(ann, "Hers"), live = await ann.make("doc", "Live");
  await h.remove(ann.ctx.supabase, ann.ctx.user, hers);
  const [shown] = await h.trashed(ann.ctx.supabase, ann.ctx.user);
  for (const id of [hers, live, "../ann", "%2e%2e", "", "x".repeat(300)]) {
    await assert.rejects(h.purge(bob.ctx.supabase, bob.ctx.user, id, { trashedOnly: true, before: justAfter(shown.deletedAt) }), /no artifact/);
  }
  await assert.rejects(h.purge(ann.ctx.supabase, ann.ctx.user, live, { trashedOnly: true }), /no artifact/, "not in the Trash: not for good");
  assert.ok(w.row(hers) && w.row(live));
  assert.ok([...w.db.files.keys()].some((f) => f.startsWith(`ann/${hers}/`)), "her files are there");
});

test("a failure halfway, after it left the Trash, says it's gone (and the rest is finished next time)", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host();
  const id = await withPicture(ann, "Plan");
  await h.remove(ann.ctx.supabase, ann.ctx.user, id);
  const failing = { ...ann.ctx.supabase, storage: { from: () => ({ ...ann.ctx.supabase.storage.from(), remove: async () => ({ data: null, error: { message: "storage is down" } }) }) } };
  const e = await purgeRow(failing, "ann", id, { trashedOnly: true }).then(() => null, (x) => x);
  assert.ok(e, "it throws");
  assert.equal(e.data?.gone, true, "and says it's out of the Trash");
  assert.deepEqual(await h.trashed(ann.ctx.supabase, ann.ctx.user), [], "it isn't listed any more");
});

test("what the page says after, from the Trash read again: gone, still there by name, restored elsewhere, come in meanwhile", () => {
  const A = { id: "a", title: "Alpha" }, B = { id: "b", title: "Bravo" }, C = { id: "c", title: "Charlie" }, D = { id: "d", title: "Delta" };
  const gone404 = Object.assign(new Error("it was put back in the Trash or restored meanwhile"), { gone: true });
  // A went; B's answer was lost but it's gone; C was put back in the Trash since (404, still listed); D restored elsewhere.
  const r = { done: [{ item: A }], failed: [{ item: B, error: new Error("the site can't be reached") }, { item: C, error: gone404 }, { item: D, error: gone404 }] };
  const o = afterGood([A, B, C, D], ["c", "e"], r, { all: true });
  assert.equal(o.text, "Deleted 2 renders for good. “Charlie” is still in the Trash (it was put back in the Trash or restored meanwhile). “Delta” was restored somewhere else meanwhile and is in Your renders. One render put in the Trash meanwhile stays.");
  assert.equal(o.error, false, "nothing failed that the person must do again");
  const down = afterGood([A, B], ["a", "b"], { done: [], failed: [{ item: A, error: new Error("the site couldn't do it just now") }, { item: B, error: new Error("x") }] });
  assert.equal(down.text, "Nothing was deleted. “Alpha”, “Bravo” are still in the Trash (the site couldn't do it just now).");
  assert.equal(down.error, true);
  assert.match(afterGood([A], null, { done: [], failed: [{ item: A, error: new Error("the site can't be reached") }] }).text, /^Couldn't do it for that one/);
});
