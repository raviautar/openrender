// What a dashboard reads from web addresses on the hosted site (site/lib/supabase/host.mjs over the fake Supabase, a feed
// of its own): the readings run beside the render's turns, so several load side by side, an edit of the dashboard doesn't
// wait for a slow address, and they take turns with the other readings of addresses in this process. Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { hosted } from "./fake-supabase.mjs";

process.env.OPENRENDER_FSYNC ??= "0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let now = 0, most = 0, hold = null;
const feed = http.createServer(async (q, r) => { now++; most = Math.max(most, now); if (hold) await hold; now--; r.writeHead(200, { "content-type": "text/csv" }); r.end("Name,Amount\nRent,100\nFood,31\n"); });
await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
feed.unref();
const URL = `http://127.0.0.1:${feed.address().port}/costs.csv`;
process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const holding = () => { let free; most = 0; hold = new Promise((ok) => { free = ok; }); return () => { hold = null; free(); }; };

async function dashboard(who, n) {
  const id = await who.make("data", "Costs"), at = `/api/artifacts/${id}/dash`;
  good(await who.call("POST", `${at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Costs</h1>" } }, ...Array.from({ length: n }, (_, i) => ({ op: "set", path: `datasets/feed${i}`, data: { source: { kind: "url", url: `${URL}?n=${i}` } } }))] }), "written");
  return { id, at, read: (i, x = {}) => who.call("POST", `${at}/source/feed${i}`, x) };
}

test("an edit of a dashboard doesn't wait for a slow address it reads, and its addresses are read side by side", async (t) => {
  const w = hosted(t), ann = w.person("ann"), d = await dashboard(ann, 2), free = holding();
  const reads = [d.read(0), d.read(1)];
  await sleep(300);
  assert.equal(most, 2, "side by side");
  const edit = ann.call("POST", `${d.at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Costs in May</h1>" } }] });
  const first = await Promise.race([edit, sleep(1500)]);
  free();
  assert.ok(first, "the edit waited for the address");
  good(await edit, "edited");
  for (const r of await Promise.all(reads)) assert.deepEqual([r.status, r.body.status, r.body.rows?.length], [200, "ok", 2], JSON.stringify(r.body).slice(0, 200));
});

test("one of its versions, a source being tried and its rows as a file are read the same way; an address that says no is said", async (t) => {
  const w = hosted(t), ann = w.person("ann"), d = await dashboard(ann, 1), was = good(await ann.call("GET", `${d.at}/versions`), "versions"), v = (was.versions || was)[0].id;
  const free = holding(), asks = [d.read(0, { from: v }), d.read(0, { source: { kind: "url", url: `${URL}?tried=1` } }), ann.call("GET", `${d.at}/source/feed0?format=csv`)];
  await sleep(300);
  assert.equal(most, 3);
  free();
  const [old, tried, file] = await Promise.all(asks);
  assert.deepEqual([old.body.rows?.length, tried.body.rows?.length, file.status], [2, 2, 200], JSON.stringify([old.body, tried.body]).slice(0, 300));
  const far = await d.read(0, { source: { kind: "url", url: "http://127.0.0.1:9/other.csv" } });
  assert.equal(far.status, 403, "only what the dashboard reads already");
  good(await ann.call("POST", `${d.at}/write`, { writes: [{ op: "set", path: "datasets/off", data: { source: { kind: "url", url: "http://10.0.0.1/costs.csv" } } }] }), "written");
  const off = await ann.call("POST", `${d.at}/source/off`, {});
  assert.deepEqual([off.status, off.body.status, off.body.refused], [200, "error", true], JSON.stringify(off.body));
});

test("three of a person's addresses are read at a time and four in all, the others wait; every one is answered", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), a = await dashboard(ann, 8), b = await dashboard(bob, 3), free = holding();
  const mine = Array.from({ length: 8 }, (_, i) => a.read(i));
  await sleep(400);
  assert.equal(most, 3, "three of one person's");
  const theirs = Array.from({ length: 3 }, (_, i) => b.read(i));
  await sleep(400);
  assert.equal(most, 4, "four in all");
  free();
  for (const r of await Promise.all([...mine, ...theirs])) assert.deepEqual([r.status, r.body.status, r.body.rows?.length], [200, "ok", 2], JSON.stringify(r.body).slice(0, 200));
  assert.equal(most, 4);
});

test("a dashboard with many versions shows its numbers without them: none comes down for a reading or the page's report, only for the old version being shown", async (t) => {
  const w = hosted(t), ann = w.person("ann"), d = await dashboard(ann, 1), words = "words of an old page ".repeat(20000);
  good(await ann.call("POST", `${d.at}/write`, { writes: [{ op: "set", path: "datasets/saved", data: { source: { kind: "store", path: "data/x" } } }] }), "written");
  for (let i = 0; i < 8; i++) {
    good(await ann.call("POST", `${d.at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: `<h1>${i}</h1><!-- ${i} ${words} -->` } }] }), "written");
    const v = good(await ann.call("GET", `${d.at}/versions`), "versions");
    good(await ann.call("PATCH", `/api/artifacts/${d.id}/versions/${(v.versions || v)[0].id}`, { name: `Draft ${i}` }), "named");
  }
  const old = Object.entries(w.row(d.id).content.blobs || {}).filter(([f]) => f.startsWith(".dash-history/")), v = /([\w-]+)\.json$/.exec(old[0]?.[0])?.[1], seq = good(await ann.call("GET", d.at), "read").seq;
  assert.ok(old.length >= 4, `old versions are in the bucket: ${old.length}`);
  let asked = 0; w.db.H.wait = async (i) => { if (i.op === "download" && old.some(([f, x]) => i.p.endsWith(f) || i.p.includes(x.hash))) asked++; };
  for (const name of ["saved", "feed0"]) { assert.equal(good(await ann.call("POST", `${d.at}/source/${name}`, {}, w.newHost()), name).status, "ok"); assert.equal(asked, 0, `${name}: none came down`); }
  const two = w.newHost();
  good(await ann.call("POST", `${d.at}/report`, { check: { state: "passed", page: [], at: new Date().toISOString() }, seq, showing: "published" }, two), "the report");
  assert.equal(asked, 0, "the report: none came down");
  // that instance then takes an edit: every old version is still the render's
  good(await ann.call("POST", `${d.at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Now</h1>" } }] }, two), "written on it");
  const now = w.row(d.id).content; for (const [f] of old) assert.ok(now.blobs[f] || now.files[f], `${f} is kept`);
  for (const name of ["saved", "feed0"]) { asked = 0; assert.equal(good(await ann.call("POST", `${d.at}/source/${name}`, { from: v }, w.newHost()), "an old version's").status, "ok"); assert.ok(asked > 0, `${name} as version ${v} had it: that one is fetched`); }
});
