// A source's name looked up by DNS itself, each try within its time (lib/net-guard.mjs boundedLookup): a DNS server that
// takes the question and never answers gives up in the time given, and the lookup holds none of the threads the
// server's files are read on. No real DNS server is asked: a socket on this computer that never answers.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import dgram from "node:dgram";
import fs from "node:fs/promises";
import { boundedLookup, resolvePublic } from "../lib/net-guard.mjs";

const quiet = dgram.createSocket("udp4");
let asked = 0;
quiet.on("message", () => { asked++; });          // heard, never answered
await new Promise((ok) => quiet.bind(0, "127.0.0.1", ok));
after(() => quiet.close());

test("a DNS server that never answers: the lookup gives up in its time with a plain error, and files are read meanwhile", async () => {
  const lookup = boundedLookup({ timeout: 300, tries: 1, servers: [`127.0.0.1:${quiet.address().port}`] });
  const t = Date.now();
  // eight at once: getaddrinfo would hold all four of libuv's threads; reading a file meanwhile still comes back at once
  const all = Promise.allSettled(Array.from({ length: 8 }, (_, i) => resolvePublic(`slow${i}.example.org`, { lookup })));
  const f = Date.now();
  await fs.readFile(new URL(import.meta.url));
  assert.ok(Date.now() - f < 200, "a file read isn't held by the lookups");
  const out = await all;
  assert.ok(Date.now() - t < 3000, `gave up in ${Date.now() - t} ms`);
  assert.ok(asked > 0, "the server was asked");
  for (const r of out) {
    assert.equal(r.status, "rejected");
    assert.equal(r.reason.code, "ETIMEOUT");
    assert.match(r.reason.message, /^slow\d\.example\.org wasn't looked up: its DNS server didn't answer$/);
  }
});

test("an address is never looked up, and a private one is refused as before", async () => {
  const lookup = () => { throw new Error("not asked"); };
  assert.deepEqual(await resolvePublic("93.184.215.14", { lookup }), [{ address: "93.184.215.14", family: 4 }]);
  await assert.rejects(resolvePublic("10.0.0.1", { lookup }), { code: "EPRIVATE" });
});
