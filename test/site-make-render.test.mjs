// New design, New doc and the others on the hosted site's own pages (site/app/(app)/make-render.mjs): without a line, or
// with a server that says nothing or breaks, the page stays and says why; asked again after a lost answer it is the same
// render; the page of the button never posts the form when it has script.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeRender } from "../site/app/(app)/make-render.mjs";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

test("a new render: its address when it is made, what to say when it isn't, and nothing asked for while offline", async () => {
  const sent = [], how = (answer, more = {}) => ({ online: () => true, send: async (url, o) => { sent.push({ url, ...JSON.parse(o.body) }); return answer(o); }, ...more });
  assert.deepEqual(await makeRender({ type: "design", title: "Design, 25 Dec 19:52" }, how(() => json(201, { id: "a b" }))), { go: "/a/a%20b" });
  assert.deepEqual([sent[0].url, sent[0].type, sent[0].title], ["/api/artifacts", "design", "Design, 25 Dec 19:52"]);
  sent.length = 0;
  assert.match((await makeRender({ type: "doc" }, how(() => json(201, { id: "x" }), { online: () => false }))).error, /You're offline\. Nothing was made/);
  assert.equal(sent.length, 0);
  assert.deepEqual(await makeRender({ type: "doc" }, how(() => json(401, { error: "signed out" }))), { go: "/signin?next=%2Frenders" });
  assert.deepEqual(await makeRender({ type: "doc" }, how(() => json(400, { error: "you have too many renders" }))), { error: "Not made: you have too many renders" });
  assert.match((await makeRender({ type: "doc" }, how(() => new Response("<h1>Bad gateway</h1>", { status: 502 })))).error, /didn't work/);
  const awake = setTimeout(() => {}, 5000);      // (the limit's own clock keeps no process going)
  assert.match((await makeRender({ type: "doc" }, how((o) => new Promise((_, no) => o.signal.addEventListener("abort", () => no(o.signal.reason))), { limit: 30 }))).error, /can't be reached/);
  clearTimeout(awake);
});

test("a new render whose answer was lost, asked for again: the same one; the next one is another, and so is one asked for much later", async () => {
  const made = new Map(), mids = [];
  let line = false, at = 1000;
  const how = { online: () => true, now: () => at, send: async (_, o) => { const { mid } = JSON.parse(o.body); mids.push(mid); if (!made.has(mid)) made.set(mid, `r${made.size + 1}`); if (!line) throw new TypeError("Failed to fetch"); return json(201, { id: made.get(mid) }); } };
  assert.match((await makeRender({ type: "sheet" }, how)).error, /can't be reached/);
  line = true;
  assert.deepEqual(await makeRender({ type: "sheet" }, how), { go: "/a/r1" });
  assert.deepEqual(await makeRender({ type: "sheet" }, how), { go: "/a/r2" });
  line = false;
  await makeRender({ type: "sheet" }, how);
  line = true; at += 6 * 60000;
  assert.deepEqual(await makeRender({ type: "sheet" }, how), { go: "/a/r4" });
  assert.match(mids[0], /^[\w-]{8,64}$/);
});

test("the button keeps the page: the form is posted only without script", () => {
  const src = fs.readFileSync(new URL("../site/app/(app)/new-render.tsx", import.meta.url), "utf8");
  assert.match(src, /onSubmit=\{async \(e\) => \{\s*e\.preventDefault\(\);/);
  assert.match(src, /action="\/api\/renders"/);
});
