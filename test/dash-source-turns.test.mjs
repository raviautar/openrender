// The addresses a dashboard reads, asked of the app itself (lib/dash.mjs addressTurns): as the hosted site runs it, for many
// people at once, each reading takes its turn; on your own computer there are none. Through the site: host-dash-source.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./helpers.mjs";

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

// The site's own browser opens a dashboard for its picture and asks the app itself, not through the site.
for (const site of [true, false]) test(site ? "the page a picture is taken of reads its addresses in the same turns" : "on your own computer there are no turns: every address is asked at once", async (t) => {
  const s = await startServer({ watch: false, browser: null, codeRenders: !site });
  t.after(() => s.stop());
  const who = { call: async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; } };
  who.make = async (type, title) => good(await who.call("POST", "/api/artifacts", { type, title }), "made").id;
  const d = await dashboard(who, 6), free = holding(), reads = Array.from({ length: 6 }, (_, i) => d.read(i));
  await sleep(400);
  const at = most; free();
  for (const r of await Promise.all(reads)) assert.deepEqual([r.status, r.body.status, r.body.rows?.length], [200, "ok", 2], JSON.stringify(r.body).slice(0, 200));
  assert.equal(at, site ? 3 : 6);
});
