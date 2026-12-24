// A sheet's source read by a page's timer on the hosted site (site/lib/supabase/host.mjs over the fake Supabase, a feed
// of its own): the reading doesn't hold up the person's edits of the sheet (it runs beside the render's turns); a timed
// ask is held to the source's own minutes from the sheet, not to what the page says; two timed readings at a time in a
// process (each may hold some 200 MB at the caps). Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { hosted } from "./fake-supabase.mjs";

process.env.OPENRENDER_FSYNC ??= "0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let hits = 0, now = 0, most = 0, hold = null;
const feed = http.createServer(async (q, r) => { hits++; now++; most = Math.max(most, now); try { if (hold) await hold; } finally { now--; } r.writeHead(200, { "content-type": "text/csv" }); r.end("Name,Amount\nRent,100\nFood,31\n"); });
await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
feed.unref();
const URL = `http://127.0.0.1:${feed.address().port}/costs.csv`;
process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;

// A sheet with a source at A1, added as a page would (with its values: nothing is read), every minute.
async function sheetWith(who, every = 1) {
  const id = await who.make("sheet"), at = `/api/artifacts/${id}/sheet`;
  let r = await who.call("POST", `${at}/ops`, { ops: [{ op: "source.add", at: "A1", kind: "url", url: URL, values: [["Name", "Amount"], ["Rent", 100], ["Food", 30]] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const src = r.body.results[0].id, sheet = r.body.results[0].sheet;
  r = await who.call("POST", `${at}/ops`, { ops: [{ op: "source.update", source: src, every }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id, at, src, sheet };
}
const tick = (who, s, every = 1) => who.call("POST", `${s.at}/pull`, { sheet: s.sheet, source: s.src, every });

test("an edit sent while a timed reading waits on a slow address is saved at once", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann);
  let free; hold = new Promise((ok) => { free = ok; });
  const reading = tick(ann, s);
  await sleep(200);
  const t0 = Date.now();
  const r = await ann.call("POST", `${s.at}/ops`, { ops: [{ op: "cells.set", at: "D2", values: [["paid"]] }] });
  const took = Date.now() - t0;
  free(); hold = null;
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(took < 1500, `the edit waited ${took} ms for the address`);
  assert.equal((await reading).status, 200);
});

test("a timed ask is held to the source's own minutes from the sheet, whatever the page says", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann, 1);
  hits = 0;
  const a = await tick(ann, s, 0.0001);
  await sleep(100);
  const b = await tick(ann, s, 0.0001);
  assert.equal(a.status, 200);
  assert.equal(b.body.skip, true, JSON.stringify(b.body));
  assert.equal(hits, 1);
});

test("timed readings run two at a time in a process, the next waiting for one to end", async (t) => {
  const w = hosted(t), ann = w.person("ann"), sheets = [];
  for (let i = 0; i < 4; i++) sheets.push(await sheetWith(ann));
  let free; hold = new Promise((ok) => { free = ok; });
  most = 0;
  const all = Promise.all(sheets.map((s) => tick(ann, s)));
  await sleep(500);
  assert.equal(most, 2);
  free(); hold = null;
  const r = await all;
  assert.deepEqual(r.map((x) => x.status), [200, 200, 200, 200]);
  assert.equal(most, 2);
});
