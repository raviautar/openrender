// The small pictures of a person's boards on the hosted site: which ones there are is asked while a design is open, at most
// once a minute. All their names once on an instance, then only the newest: after months of work they are thousands.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";

test("hosted: the names of all the board pictures are read once, then the newest until a known one", async (t) => {
  const w = hosted(t), me = "00000000-0000-4000-8000-0000000000c8", ann = w.person(me), id = await ann.make("design", "Seeds");
  const name = (n) => `${n.toString(16).padStart(16, "0")}-390x844.jpg`, put = (from, to) => { for (let n = from; n < to; n++) w.db.files.set(`${me}/.thumbs/${name(n)}`, Buffer.from("PICTURE")); };
  put(0, 2300);
  const host = w.newHost({ browser: { path: process.execPath, ready: async () => process.execPath } }), asked = [];
  w.db.H.wait = async (i) => { if (i.op === "list" && i.p.endsWith("/.thumbs")) asked.push([i.offset, i.limit]); };
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const look = async () => { asked.length = 0; assert.equal((await ann.call("GET", `/api/artifacts/${id}/thumbs`, null, host)).status, 200); return asked.slice(); };
  assert.deepEqual(await look(), [[0, 1000], [1000, 1000], [2000, 1000]], "every name the first time");
  assert.deepEqual(await look(), [], "not again within a minute");
  now += 61e3;
  assert.deepEqual(await look(), [[0, 100]], "nothing new: the newest hundred");
  put(2300, 2450);
  now += 61e3;
  assert.deepEqual(await look(), [[0, 100], [100, 100]], "150 new ones: read until one that was known");
  now += 61e3;
  assert.deepEqual(await look(), [[0, 100]]);
  // one of the new ones, taken on another instance, is handed out here
  assert.equal((await ann.call("GET", `/thumbs/${name(2301)}`, null, host)).status, 200);
});
