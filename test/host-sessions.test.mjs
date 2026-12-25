// On the hosted site each person has an app in one process: which agent sessions were at work when (lib/agent-sessions.mjs)
// is that app's own, so one person's many sessions can't push another's out and make her second chat's earlier work
// someone else's (GET /api/artifacts/<id>/agent: mine). Made-up people (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { openSessions } from "../lib/agent-sessions.mjs";
import { ROOT } from "./helpers.mjs";
import "./fixtures/no-supabase-js.mjs";

const { createMcp } = await import("../site/lib/supabase/agent.mjs");

test("one app's sessions are its own; the cap pushes out only its own", () => {
  const a = openSessions({ max: 3 }), b = openSessions({ max: 3 });
  a.touch("one", "Claude", 1000); a.touch("two", "Claude", 2000);
  for (let k = 0; k < 10; k++) b.touch(`x${k}`, "Codex", 3000 + k);
  assert.equal(a.earlier("one", "two"), true);
  assert.equal(b.earlier("one", "two"), false);
});

test("hosted: another person's 2,000 made-up sessions don't make her earlier chat's change someone else's", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob");
  const as = (session) => ({ "x-openrender-session": session, "x-openrender-agent": "Claude" });
  const call = (who, method, url, body, headers) => w.host().handle({ method, url, headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? Buffer.from(JSON.stringify(body)) : null }, who.ctx).then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const id = await ann.doc("Plan", "One.\n");
  // her first chat's change, through the hosted MCP
  const mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" });
  const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "edit_doc", arguments: { id, edits: [{ find: "One.", replace: "One. Two." }] } } }, { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } })).json;
  assert.ok(!r.result.isError, JSON.stringify(r));
  await new Promise((r) => setTimeout(r, 5));
  const mine = async () => (await call(ann, "GET", `/api/artifacts/${id}/agent`, null, as("b".repeat(16)))).body.changes.map((c) => c.mine);
  assert.deepEqual(await mine(), [true], "her second chat counts the first's change as its own");
  const other = await bob.doc("Notes", "x\n");
  for (let k = 0; k < 2001; k++) await call(bob, "GET", `/api/artifacts/${other}/agent`, null, as(`bob${String(k).padStart(12, "0")}`));
  assert.deepEqual(await mine(), [true], "still, after another person's 2,001 sessions");
});
