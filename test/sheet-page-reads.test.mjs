// An open sheet on the hosted site, which comes by every few seconds (viewer/artifact.js) instead of hearing events: what
// it asks for, and how often. A sheet nobody changed isn't read again; one an agent changed brings those cells alone; and
// an answer older than this page's own edits isn't asked for again without a pause.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, net, sleep, shown } from "./sheet-page.mjs";

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

const reads = (list, at) => list.filter((u) => u.startsWith(`${at}?`) || u === at);
async function open(t) {
  const S = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Seeds", 4], ["Compost", 6]] }]), asked = [];
  net.gate = async (url, o, go) => { const r = await go(); if (!o.method || o.method === "GET") asked.push(url); return r; };
  t.after(() => { net.gate = null; return S.stop(); });
  return { S, asked };
}

test("a sheet whose time didn't move isn't read again; one an agent changed brings the changed cells", async (t) => {
  const { S, asked } = await open(t), now = "2026-12-25T10:00:00.000Z";
  await S.page.refreshIfChanged(now);
  asked.length = 0;
  for (let i = 0; i < 5; i++) await S.page.refreshIfChanged(now);
  assert.deepEqual(reads(asked, S.at), []);
  await S.agent([{ op: "cells.set", at: "B3", values: [[7]] }]);
  await S.page.refreshIfChanged("2026-12-25T10:00:05.000Z");
  assert.equal(reads(asked, S.at).length, 1);
  assert.match(reads(asked, S.at)[0], /cells=1/);
  assert.equal(shown("B3"), "7");
  asked.length = 0;
  await S.page.refreshIfChanged("2026-12-25T10:00:05.000Z");
  assert.deepEqual(reads(asked, S.at), []);
});

test("an answer older than this page's own edits is asked for once more, then in a while, not over and over", async (t) => {
  const { S, asked } = await open(t);
  net.gate = async (url, o, go) => {
    const r = await go();
    if (o.method && o.method !== "GET") return r;
    asked.push(url);
    if (!url.startsWith(S.at + "?")) return r;
    return new Response(JSON.stringify({ ...(await r.json()), seq: 0 }), { status: 200, headers: { "content-type": "application/json" } });
  };
  asked.length = 0;
  S.page.refreshIfChanged("2026-12-25T10:00:00.000Z");
  await sleep(1000);
  const n = reads(asked, S.at).length;
  net.gate = null;      // the right answer again: it takes it, and nothing goes on asking
  await S.page.refreshIfChanged("2026-12-25T10:00:05.000Z");
  assert.ok(n >= 1 && n <= 3, `asked ${n} times in a second`);
});
