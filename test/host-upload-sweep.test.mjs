// Files sent with a file pass and never brought in, swept for everybody past their time, a few folders at a time
// (site/lib/supabase/upload-sweep.mjs), through a stand-in for Storage's REST.
import test from "node:test";
import assert from "node:assert/strict";
import { openSweep } from "../site/lib/supabase/upload-sweep.mjs";
import { UPLOAD_KEEP_MS } from "../site/lib/supabase/upload-pass.mjs";

function storage(names) {
  const files = new Set(names), asked = [];
  const fetch = async (u, o) => {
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
