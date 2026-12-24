// An agent at work before its first write: its reads (any GET with its session) are told to the artifact's pages, and
// the page says "Claude is reading", then "Claude is working" while it thinks, until it writes or goes quiet. Once it has
// written, a read of it looking at its work says "reading" for a moment only. What it sends (a suggestion, a reply)
// ends it as a write does. Its tools say times in this computer's zone. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { createLive, READING_MS } from "../viewer/agent-live.js";
import { localTimes } from "../mcp/tools.mjs";

let S;
const heard = [], stop = new AbortController();
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const r = (await fetch(S.url + "/api/events", { signal: stop.signal })).body.getReader();
  (async () => {
    let buf = "";
    try { for (;;) { const { value, done } = await r.read(); if (done) return; buf += Buffer.from(value).toString("utf8"); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const d = /^data: (.*)$/m.exec(buf.slice(0, i)); buf = buf.slice(i + 2); if (d) try { heard.push(JSON.parse(d[1])); } catch {} } } } catch {}
  })();
});
after(async () => { stop.abort(); await S.stop(); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const as = (session) => ({ "x-openrender-session": session, "x-openrender-agent": "Claude" });

test("an agent's read is told to the page; the person's own reads are not", async () => {
  const a = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "Plan" }) })).json();
  heard.length = 0;
  await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`);                            // the page itself
  await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`, { headers: as("sess-one-1") });
  await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`, { headers: as("sess-one-1") });   // (within 4 s: once)
  await fetch(`${S.url}/api/comments?id=${a.id}&status=open&as=agent`, { headers: as("sess-two-2") });
  await wait(300);
  const reads = heard.filter((e) => e.type === "agent" && e.state === "reading");
  assert.deepEqual(reads.map((e) => [e.id, e.agent.name]), [[a.id, "Claude"], [a.id, "Claude"]], "one for each agent's first read, none for the page's");
  await fetch(`${S.url}/api/artifacts/${a.id}/comments`, { method: "POST", headers: { ...as("sess-two-2"), "content-type": "application/json" }, body: JSON.stringify({ text: "Asked", anchor: { x: 1, y: 1 } }) });
  await wait(300);
  assert.ok(heard.some((e) => e.type === "agent" && e.state === "did" && e.id === a.id), "what it sends is told too");
});

test("the page: reading, then working, until a write or quiet; after a write, a read is a moment", () => {
  let t = 1e12;
  const L = createLive({ now: () => t });
  const claude = { name: "Claude", kind: "agent" };
  L.event({ type: "agent", state: "reading", agent: claude });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: true });
  t += 7000;
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: false }, "it thinks: working");
  assert.ok(L.next() > 0 && L.next() <= READING_MS);
  t += READING_MS;
  assert.equal(L.view().reading, null, "quiet: gone");
  // A read, then its write: writing, not reading.
  L.event({ type: "agent", state: "reading", agent: claude });
  L.event({ type: "agent", state: "wrote", agent: claude, change: { id: "c1", agent: claude, at: new Date(t).toISOString(), places: [] }, places: [] });
  assert.equal(L.view().reading, null);
  assert.ok(L.view().writing);
  // Reading what it did: a moment, not 45 seconds of "working".
  t += 7000;
  L.event({ type: "agent", state: "reading", agent: claude });
  t += 7000;
  assert.equal(L.view().reading, null);
  // A suggestion sent (no write of the text): "working" goes a moment after.
  t += 200000;
  L.event({ type: "agent", state: "reading", agent: claude });
  L.event({ type: "agent", state: "did", agent: claude });
  t += 2000;
  assert.equal(L.view().reading, null);
});

test("times in a tool's answer are this computer's", () => {
  const out = localTimes(`"at": "2026-12-24T17:47:44.955Z", "undone": "by You, 2026-12-24T17:45:48Z"`);
  assert.doesNotMatch(out, /\d\dZ\b/);
  const d = new Date("2026-12-24T17:47:44Z"), o = -d.getTimezoneOffset();
  assert.match(out, new RegExp(`"at": "2026-12-24T${String(new Date(d.getTime() + o * 60000).getUTCHours()).padStart(2, "0")}:47:44[+-]\\d\\d:\\d\\d"`));
  assert.equal(Date.parse(/"at": "([^"]+)"/.exec(out)[1]), Date.parse("2026-12-24T17:47:44Z"), "the same moment");
});
