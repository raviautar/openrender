// The hosted site takes 4.5 MB in one request: what the pages do about a long CSV, a big paste, a photo and a video
// before they send it (viewer/site-size.js, viewer/import-kinds.js, viewer/save-queue.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { zipLong, fitMedia, refusal } from "../viewer/site-size.js";
import { whyNot, MOST_HOSTED } from "../viewer/import-kinds.js";
import { createSaveQueue } from "../viewer/save-queue.js";

const site = { hosted: async () => true }, own = { hosted: async () => false };
const csv = "Loaf and butter,12,Harbour street\n".repeat(200000);      // 6.6 MB

test("text over the limit goes zipped to the hosted site, and as it is everywhere else", async () => {
  const z = await zipLong(csv, site);
  assert.deepEqual(z.headers, { "x-oa-zip": "gzip" });
  assert.ok(z.body.size < MOST_HOSTED / 4);
  assert.equal(zlib.gunzipSync(Buffer.from(await z.body.arrayBuffer())).toString(), csv);
  assert.deepEqual(await zipLong(csv, own), { body: csv, headers: {} });
  assert.deepEqual(await zipLong("short", { hosted: () => assert.fail("not asked for what fits") }), { body: "short", headers: {} });
  const f = new File([csv], "till.csv");
  assert.deepEqual((await zipLong(f, site)).headers, { "x-oa-zip": "gzip" }, "a file too");
});

test("which files come in: long text does, an Excel file of the same size doesn't, in words", () => {
  const f = (name, mb) => ({ name, size: mb * (1 << 20) });
  assert.equal(whyNot(f("till.csv", 12), { hosted: true }), null);
  assert.equal(whyNot(f("notes.md", 6), { hosted: true }), null);
  assert.match(whyNot(f("till.csv", 60), { hosted: true }), /^the hosted site takes files of up to 4 MB/);
  assert.match(whyNot(f("till.xlsx", 12), { hosted: true }), /takes files of up to 4 MB, and this one is 12 MB/);
  assert.equal(whyNot(f("till.xlsx", 12)), null, "on his own computer it comes in");
});

test("a video or a moving picture that is too big is refused in words, before it is sent", async () => {
  const big = (name, type) => Object.defineProperty(new File(["x"], name, { type }), "size", { value: 23 << 20 });
  await assert.rejects(fitMedia(big("clip.mp4", "video/mp4"), site), /^Error: “clip\.mp4” is 23 MB, and the hosted site takes files of up to 4 MB\. A shorter or smaller one goes in$/);
  await assert.rejects(fitMedia(big("dance.gif", "image/gif"), site), /“dance\.gif” is 23 MB/);
  const v = big("clip.mp4", "video/mp4"), small = new File(["x"], "a.png", { type: "image/png" });
  assert.equal(await fitMedia(v, own), v);
  assert.equal(await fitMedia(small, { hosted: () => assert.fail("not asked for what fits") }), small);
  assert.equal(refusal({ status: 413 }, null), "it's more than the hosted site takes at once (4 MB)");
  assert.equal(refusal({ status: 413 }, { error: "its own words" }), "its own words");
});

test("a save the site refuses for its size says so in words, not as a number", async () => {
  const said = [];
  const Q = createSaveQueue({ url: "/x", client: "c", fetch: async () => ({ ok: false, status: 413, statusText: "", json: async () => { throw new Error("no JSON"); } }), onRefused: (message) => said.push(message), onSaved() {}, onState() {} });
  Q.add([{ op: "cells.set", at: "A1", values: [[1]] }]);
  for (let i = 0; i < 100 && !said.length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(said, ["that's more than the hosted site takes at once"]);
});
