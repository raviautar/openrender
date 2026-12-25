// "Claude is reading" on the hosted site: what the app tells its own pages of an agent at work (lib/http.mjs readSign)
// is kept for the MCP route, which sends it over Supabase Realtime's broadcast on a name only that person's page gets
// (site/lib/supabase/host.mjs signs), after the agent's answer has gone.

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import "./fixtures/no-supabase-js.mjs";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";

const { createMcp } = await import("../site/lib/supabase/agent.mjs");
const call = async (mcp, ctx, name, args) => (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx)).json;

// A stand-in for Realtime's broadcast address, and the site's settings pointing at it.
async function realtime(t) {
  const got = [], server = http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { if (req.method !== "POST") return res.writeHead(404).end();       // the question to an open page (ask-page.mjs): none here
    got.push({ url: req.url, key: req.headers.apikey, body: JSON.parse(b) }); res.writeHead(202).end(); }); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const keep = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENRENDER_TALK_SECRET"].map((k) => [k, process.env[k]]);
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${server.address().port}`, NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-made-up", SUPABASE_SERVICE_ROLE_KEY: "service-made-up" });
  delete process.env.OPENRENDER_TALK_SECRET;
  t.after(() => { server.close(); for (const [k, v] of keep) v == null ? delete process.env[k] : (process.env[k] = v); });
  return got;
}

test("an agent's read of a doc on the site reaches that doc's open page: kept for the route, sent on a name only its person's page asks for", async (t) => {
  const got = await realtime(t);
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), id = await ann.doc("Plan", "One.\n"), host = w.host();
  const mcp = createMcp({ host, repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "c".repeat(16) } };
  assert.ok(!(await call(mcp, ctx, "get_doc", { id })).result.isError);
  const signs = host.takeSigns(ann.ctx.user.id);
  assert.ok(signs.some((e) => e.type === "agent" && e.id === id && e.state === "reading" && e.agent.name === "Claude"), JSON.stringify(signs));
  assert.deepEqual(host.takeSigns(ann.ctx.user.id), [], "taken once");
  await host.sendSigns(ann.ctx.user.id, signs);
  assert.equal(got.length, 1);
  assert.equal(got[0].url, "/realtime/v1/api/broadcast");
  assert.equal(got[0].key, "service-made-up");
  const m = got[0].body.messages.find((x) => x.payload.state === "reading");
  assert.equal(m.event, "agent");
  assert.equal(m.payload.id, id);
  // Where her page listens: the same name, with the public key; another person's page for the same id gets another.
  const where = (await ann.call("GET", `/api/artifacts/${id}/signs`)).body;
  const { ttl, ...rest } = where;
  assert.deepEqual(rest, { via: "realtime", url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: "anon-made-up", topic: m.topic });
  assert.ok(ttl > 0 && ttl <= 86400000, "the name is the day's: asked again when it runs out");
  const other = (await bob.call("GET", `/api/artifacts/${id}/signs`)).body;
  assert.notEqual(other.topic, m.topic);
});

test("the agent's call doesn't wait for the page or fail with it: a broadcast that can't be sent is only missing", async (t) => {
  await realtime(t);
  process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
  const w = hosted(t), ann = w.person("ann"), host = w.host();
  await host.sendSigns(ann.ctx.user.id, [{ type: "agent", id: "abcd", state: "reading" }]);
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.deepEqual((await ann.call("GET", "/api/artifacts/abcd/signs")).body, { via: "none" });
});
