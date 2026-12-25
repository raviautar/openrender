// An agent reads a doc on the hosted site, in an instance that hasn't had it yet: none of its old versions come down from the
// bucket for that, and the read still says whose words they are. (It asked for the list of versions on every read, which
// brought all of them: 60 files, 4.2 MB, for a doc with 24.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { createMcp } from "../site/lib/supabase/agent.mjs";

test("reading a doc brings no old version of it down, and says who wrote it", async (t) => {
  const H = hosted(t), ann = H.person("ann"), id = await ann.doc("Plan", "Their first line.\n");
  const big = "A line that is there to make this old version a big one, so that it is kept in the bucket.\n".repeat(4000);
  // (a named version keeps its words, so each write after one is a version of its own)
  for (let i = 0; i < 9; i++) {
    assert.equal((await ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: `${i}\n${big}` })).status, 200);
    const [now] = (await ann.call("GET", `/api/artifacts/${id}/doc/versions`)).body;
    assert.equal((await ann.call("PATCH", `/api/artifacts/${id}/doc/versions/${now.id}`, { name: `Draft ${i}` })).status, 200);
  }
  await ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Their last line.\n" });
  const asked = []; H.db.H.wait = async (i) => { if (i.op === "download") asked.push(i.p); };
  const mcp = createMcp({ host: H.newHost(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const r = await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_doc", arguments: { id } } }, ctx), { content, isError } = r.json.result;
  assert.ok(!isError, content[0].text);
  assert.match(content[0].text, /\nWritten by [^\n]+\. Words the user wrote are changed with suggest: true/);
  assert.match(content[0].text, /Their last line\./);
  assert.ok(Object.keys(H.row(id).content.blobs || {}).filter((f) => f.startsWith("doc/.history/")).length >= 5, "old versions are in the bucket");
  assert.deepEqual(asked, [], "none came down");
});
