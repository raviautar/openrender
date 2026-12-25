// A long CSV or a big paste comes to the hosted site zipped, to fit one request of 4.5 MB (viewer/zip-long.js): the site
// unzips it and answers as for any other. The database is the in-memory stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { hosted } from "./fake-supabase.mjs";

test("a CSV and a sheet's cells sent zipped land whole; what can't be unzipped, or is far too long, is refused in words", async (t) => {
  const w = hosted(t), ann = w.person("ann"), id = await ann.make("sheet", "Till");
  const send = (url, buf, more) => ann.call("POST", `/api/artifacts/${id}/sheet/${url}`, buf, undefined, { "x-oa-zip": "gzip", ...more });
  const csv = Array.from({ length: 3000 }, (_, i) => `Loaf ${i},${i}`).join("\n");
  const up = await send("import?format=csv&name=till.csv&sheet=s1", zlib.gzipSync(csv));
  assert.equal(up.status, 200, JSON.stringify(up.body).slice(0, 200));
  const ops = JSON.stringify({ client: "p", ops: [{ op: "cells.set", at: "D1", values: [["zipped"]] }] });
  const saved = await send("ops", zlib.gzipSync(ops), { "content-type": "application/json" });
  assert.equal(saved.status, 200, JSON.stringify(saved.body).slice(0, 200));
  const { cells } = Object.values((await ann.call("GET", `/api/artifacts/${id}/sheet`)).body.sheets)[0];
  assert.deepEqual([cells.A3000?.v, cells.B3000?.v, cells.D1?.v], ["Loaf 2999", 2999, "zipped"]);
  const bad = await send("ops", Buffer.from("not zipped"));
  assert.deepEqual([bad.status, bad.body.error], [400, "What was sent can't be read. Try again."]);
  const long = await send("ops", zlib.gzipSync(Buffer.alloc(49 << 20, 32)));
  assert.deepEqual([long.status, long.body.error], [413, "That's too big: at most 48 MB at once here"]);
});

test("signed out, a zipped body isn't unzipped at all: the answer is the sign-in one, and at most a few unzip at once", async (t) => {
  const w = hosted(t), ann = w.person("ann"), id = await ann.make("sheet", "Till"), h = w.host();
  const bomb = zlib.gzipSync(Buffer.alloc(60 << 20));   // some 60 KB that would be 48 MB
  assert.ok(bomb.length < 100 * 1024);
  const t0 = process.memoryUsage().arrayBuffers;
  const r = await h.handle({ method: "POST", url: `/api/artifacts/${id}/sheet/ops`, headers: { "x-oa-zip": "gzip" }, body: bomb }, { supabase: w.db.client(null), user: null });
  assert.equal(r.status, 401);
  assert.ok(process.memoryUsage().arrayBuffers - t0 < 20 << 20, "nothing near 48 MB was made");
  // ten big ones at once from the person: a few are taken, the rest asked to come again
  const big = zlib.gzipSync(Buffer.alloc(20 << 20, 32));
  const all = await Promise.all(Array.from({ length: 10 }, () => ann.call("POST", `/api/artifacts/${id}/sheet/ops`, big, undefined, { "x-oa-zip": "gzip", "content-type": "application/json" })));
  const busy = all.filter((x) => x.status === 503).length;
  assert.ok(busy >= 8, `busy ${busy}: at most two of one person's at once`);
  assert.match(all.find((x) => x.status === 503).body.error, /Try again in a moment/);
  // one person's many don't keep another's out, and a slot is free again once its answer is out
  const bob = w.person("bob"), bid = await bob.make("sheet", "Shed");
  const mix = await Promise.all([...Array.from({ length: 6 }, () => ann.call("POST", `/api/artifacts/${id}/sheet/ops`, big, undefined, { "x-oa-zip": "gzip", "content-type": "application/json" })), bob.call("POST", `/api/artifacts/${bid}/sheet/ops`, big, undefined, { "x-oa-zip": "gzip", "content-type": "application/json" })]);
  assert.notEqual(mix.at(-1).status, 503, "bob's is taken while ann has two going");
  assert.notEqual((await ann.call("POST", `/api/artifacts/${id}/sheet/ops`, big, undefined, { "x-oa-zip": "gzip", "content-type": "application/json" })).status, 503);
});
