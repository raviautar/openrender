// Files sent with a file pass and never brought in, swept for everybody past their time, a few folders at a time
// (site/lib/supabase/upload-sweep.mjs), through a stand-in for Storage's REST.
import test from "node:test";
import assert from "node:assert/strict";
import { openSweep } from "../site/lib/supabase/upload-sweep.mjs";
import { UPLOAD_KEEP_MS } from "../site/lib/supabase/upload-pass.mjs";

function storage(names) {
  const files = new Set(names), asked = [];
  let mark = null;
  const fetch = async (u, o = {}) => {
    if (new URL(u).pathname.endsWith("/.sweep-at")) {    // where the next folder is kept
      asked.push((o.method || "GET") + " mark");
      if (o.method === "POST") { mark = o.body; return Response.json({}); }
      return mark == null ? new Response("not found", { status: 400 }) : new Response(mark);
    }
    const b = JSON.parse(o.body);
    asked.push(o.method + " " + new URL(u).pathname);
    if (o.method === "DELETE") { for (const p of b.prefixes) files.delete(p); return Response.json([]); }
    const pre = b.prefix ? `${b.prefix}/` : "", here = new Map();
    for (const f of files) if (f.startsWith(pre)) { const [n, ...more] = f.slice(pre.length).split("/"); here.set(n, { name: n, id: more.length ? null : f }); }
    return Response.json([...here.values()].sort((a, c) => (a.name < c.name ? -1 : 1)).slice(b.offset, b.offset + b.limit));
  };
  return { files, asked, fetch };
}

test("everybody's sent files past their time go, a few folders at a time; what is in its time, and renders' files, stay", async () => {
  const now = Date.now(), s = (ms) => Math.floor(ms / 1000);
  const people = Array.from({ length: 5 }, (_, i) => `0000000${i}-aaaa-bbbb-cccc-dddddddddddd`);
  const old = (p) => `${p}/.incoming/${s(now - UPLOAD_KEEP_MS - 60000)}-oldoldoldold`, fresh = (p) => `${p}/.incoming/${s(now + 60000)}-newnewnewnew`;
  const st = storage(people.flatMap((p) => [old(p), fresh(p), `${p}/r1/project/index.html`]));
  const sw = openSweep({ url: "http://storage.example", key: "service-made-up", fetch: st.fetch, batch: 2 });
  let r = await sw.run(now);
  assert.deepEqual(r, { folders: 2, removed: 2 });
  r = await sw.run(now); r = await sw.run(now);
  assert.equal(r.folders, 1, "the last of five, then from the start again");
  for (const p of people) {
    assert.ok(!st.files.has(old(p)), "an old one goes");
    assert.ok(st.files.has(fresh(p)), "one in its time stays");
    assert.ok(st.files.has(`${p}/r1/project/index.html`), "a render's file stays");
  }
  // in the background, at most once in a while an instance
  const st2 = storage([old(people[0])]), bg = openSweep({ url: "http://storage.example", key: "k", fetch: st2.fetch, every: 60000 });
  bg.soon(); bg.soon();
  await new Promise((res) => setTimeout(res, 20));
  assert.equal(st2.asked.filter((a) => a.startsWith("POST") && a.endsWith("/render-assets")).length >= 1, true);
  assert.equal(st2.asked.filter((a) => a === "DELETE /storage/v1/object/render-assets").length, 1, "once, not twice");
  // without the service key or the address: nothing
  assert.deepEqual(await openSweep({ fetch: st2.fetch }).run(), { folders: 0, removed: 0 });
});

test("the daily Trash job sweeps every folder in one go, batch after batch, and stops at its time", async () => {
  const now = Date.now(), s = (ms) => Math.floor(ms / 1000);
  const people = Array.from({ length: 7 }, (_, i) => `0000000${i}-aaaa-bbbb-cccc-eeeeeeeeeeee`);
  const old = (p) => `${p}/.incoming/${s(now - UPLOAD_KEEP_MS - 60000)}-oldoldoldold`;
  // (a person's folder holds their renders' files too, so it stays when its sent files go)
  const st = storage(people.flatMap((p) => [old(p), `${p}/r1/project/index.html`]));
  const sw = openSweep({ url: "http://storage.example", key: "service-made-up", fetch: st.fetch, batch: 3 });
  await sw.run(now);   // a sweep on a request went part of the way: all() goes on from there to the end of the round
  assert.deepEqual(await sw.all(Date.now() + 10000, now), { folders: 4, removed: 4 });
  for (const p of people) assert.ok(!st.files.has(old(p)));
  // out of time: one batch, not more
  const st2 = storage(people.map(old)), late = openSweep({ url: "http://storage.example", key: "k", fetch: st2.fetch, batch: 3 });
  assert.equal((await late.all(Date.now() - 1, now)).folders, 3);
});

test("a stray file at the top of the bucket doesn't end the round: every person's folder is still swept", async () => {
  const now = Date.now(), s = (ms) => Math.floor(ms / 1000);
  const people = Array.from({ length: 6 }, (_, i) => `0000000${i}-aaaa-bbbb-cccc-ffffffffffff`);
  const old = (p) => `${p}/.incoming/${s(now - UPLOAD_KEEP_MS - 60000)}-oldoldoldold`;
  const st = storage(["0-stray-at-the-top.txt", ...people.flatMap((p) => [old(p), `${p}/r1/project/index.html`])]);
  const r = await openSweep({ url: "http://storage.example", key: "service-made-up", fetch: st.fetch, batch: 3 }).all(Date.now() + 10000, now);
  assert.equal(r.removed, 6);
  for (const p of people) assert.ok(!st.files.has(old(p)));
  assert.ok(st.files.has("0-stray-at-the-top.txt"), "not a person's: left alone");
});

test("where the sweep stopped is kept in the bucket: another instance, or tomorrow's job, goes on from there", async () => {
  const now = Date.now(), s = (ms) => Math.floor(ms / 1000);
  const people = Array.from({ length: 7 }, (_, i) => `0000000${i}-aaaa-bbbb-cccc-999999999999`);
  const old = (p) => `${p}/.incoming/${s(now - UPLOAD_KEEP_MS - 60000)}-oldoldoldold`;
  const st = storage(people.flatMap((p) => [old(p), `${p}/r1/project/index.html`]));
  const one = (o = {}) => openSweep({ url: "http://storage.example", key: "service-made-up", fetch: st.fetch, batch: 3, ...o });
  assert.deepEqual(await one().run(now), { folders: 3, removed: 3 });
  assert.deepEqual(await one().run(now), { folders: 3, removed: 3 }, "a fresh instance takes the next three, not the first three again");
  assert.deepEqual(await one().run(now), { folders: 1, removed: 1 });
  for (const p of people) assert.ok(!st.files.has(old(p)));
  assert.ok(!st.files.has(".sweep-at") && st.asked.includes("POST mark"), "kept beside the folders, not as one of them");
  // without a mark: each instance from the first folder (as before)
  const st2 = storage(people.map(old)), bare = (o) => openSweep({ url: "http://storage.example", key: "k", fetch: st2.fetch, batch: 3, mark: null, ...o });
  await bare().run(now);
  assert.equal(st2.asked.filter((a) => a.endsWith("mark")).length, 0);
});
