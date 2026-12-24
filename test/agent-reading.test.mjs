// An agent at work before its first write: its reads (any GET with its session) are told to the artifact's pages, and
// the page says "Claude is reading", then "Claude is working" while it thinks, until it writes or goes quiet. Once it has
// written, a read of it looking at its work says "reading" for a moment only. What it sends (a suggestion, a reply)
// ends it as a write does. Its tools say times in this computer's zone. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { createLive, READING_MS } from "../viewer/agent-live.js";
import { localTime } from "../mcp/when.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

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

const HERE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/;
test("one of OpenRender's own times is said as this computer's clock says it", () => {
  const out = localTime("2026-12-24T17:47:44.955Z");
  assert.match(out, HERE);
  assert.equal(Date.parse(out), Date.parse("2026-12-24T17:47:44Z"), "the same moment");
  for (const x of [undefined, null, 1758822464955, "yesterday", "seen 2026-12-24T17:47:44Z"]) assert.equal(localTime(x), x);
});

test("a time in what the person wrote is shown to an agent as it stands there, and written back the same", async () => {
  const client = { async call(method, p, body) { const r = await fetch(S.url + p, { method, headers: { ...as("times"), ...(body == null ? {} : { "content-type": "application/json" }) }, body: body == null ? undefined : JSON.stringify(body) }), j = await r.json(); if (!r.ok) throw new ToolError(j.error); return j; } };
  const tools = makeTools({ client, link: (p) => S.url + p, agent: () => "Claude" });
  const text = 'const events = [\n  { "at": "2026-12-24T17:38:05.123Z", what: "door" },\n];\n';
  const code = await client.call("POST", "/api/artifacts", { type: "code", kind: "code", language: "javascript", title: "events.js" });
  await client.call("PUT", `/api/artifacts/${code.id}/code`, { text });
  assert.ok((await tools.call("get_code", { id: code.id })).includes('"at": "2026-12-24T17:38:05.123Z"'));
  await tools.call("edit_code", { id: code.id, edits: [{ find: '"2026-12-24T17:38:05.123Z", what: "door"', replace: '"2026-12-24T17:38:05.123Z", what: "front door"' }] });
  assert.equal((await client.call("GET", `/api/artifacts/${code.id}/code`)).text, text.replace("door", "front door"));
  const doc = await client.call("POST", "/api/artifacts", { type: "doc", title: "Log" });
  await client.call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "Down from 2026-12-24T17:38:05Z on." });
  assert.ok((await tools.call("get_doc", { id: doc.id })).includes("Down from 2026-12-24T17:38:05Z on."));
  // its own times are this computer's, wherever they are said
  for (const v of JSON.parse(await tools.call("list_versions", { id: doc.id }))) assert.match(v.at, HERE);
  for (const a of JSON.parse(await tools.call("list_artifacts", {}))) assert.match(a.updatedAt, HERE);
  assert.match(JSON.parse(await tools.call("undo_change", { id: code.id })).undone ?? "", /./);
  assert.match(JSON.stringify(JSON.parse(await tools.call("list_changes", { id: code.id }))), /"undone":"by Claude, [^"Z]+[+-]\d\d:\d\d"/);
});
