// Agents on the hosted site (site/lib/supabase/agent.mjs), over the stand-in database: what they are told and offered,
// and each signing with the name its person gave its token.

import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
const { createMcp, personForToken, newToken } = await import("../site/lib/supabase/agent.mjs");

// Two people's tokens and the two calls the site makes for one: whose it is (as the token), its name (as the service).
async function site(t, tokens) {
  const asked = { names: 0, whoami: 0 };
  const server = http.createServer((req, res) => {
    asked.whoami++;
    const known = tokens.some((x) => x.token === req.headers["x-openrender-token"]);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(known ? [{ id: "ann", email: "ann@example.invalid" }] : []));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const service = { down: false, from: (table) => { assert.equal(table, "agent_tokens"); return { select: (c) => { assert.equal(c, "name"); return { eq: (k, hash) => { assert.equal(k, "token_hash"); return { maybeSingle: async () => { asked.names++; return service.down ? { data: null, error: { message: "gone" } } : { data: { name: tokens.find((x) => x.hash === hash)?.name }, error: null }; } }; } }; } }; } };
  const person = (token, o = { service }) => personForToken(`http://127.0.0.1:${server.address().port}`, "anon", token, o);
  return { asked, service, person };
}
const call = async (mcp, ctx, name, args, meta) => { const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, ...(meta ? { _meta: meta } : {}) } }, ctx)).json; return { error: !!(r.error || r.result.isError), text: r.error?.message || r.result.content.map((c) => c.text).join("\n") }; };

test("each token's agent signs with the token's name, and two of one name are still two", async (t) => {
  const tokens = ["Claude Code", "Codex", "Codex"].map((name) => ({ name, ...newToken() })), s = await site(t, tokens), w = hosted(t), ann = w.person("ann");
  const mcp = createMcp({ host: { handle: (r, ctx) => w.host().handle(r, ctx) }, repoRoot: ROOT, siteUrl: "http://localhost" });
  const ctx = [];
  for (const x of tokens) ctx.push({ ...(await s.person(x.token)), supabase: ann.ctx.supabase });
  assert.deepEqual(ctx.map((c) => c.agent.name), ["Claude Code", "Codex", "Codex"]);
  assert.equal(new Set(ctx.map((c) => c.agent.session)).size, 3);
  for (const [i, x] of tokens.entries()) assert.ok(!x.hash.includes(ctx[i].agent.session) && !x.token.includes(ctx[i].agent.session));

  const id = await ann.doc("Notes", "One.\n\nTwo.\n\nThree.\n");
  for (const [i, word] of ["One", "Two", "Three"].entries()) { const r = await call(mcp, ctx[i], "edit_doc", { id, edits: [{ find: `${word}.`, replace: `${word} by ${i}.` }] }); assert.ok(!r.error, r.text); }
  const list = (await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes;
  assert.deepEqual(list.map((c) => c.agent.name), ["Codex", "Codex", "Claude Code"]);
  // "Your latest" is its own, also when another of the same name was later.
  const r = await call(mcp, ctx[1], "undo_change", { id });
  assert.ok(!r.error, r.text);
  const now = (await ann.call("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;
  assert.match(now, /One by 0\.[^]*Two\.[^]*Three by 2\./);
  // An agent that says its own name keeps it.
  await call(mcp, ctx[0], "edit_doc", { id, edits: [{ find: "Two.", replace: "Twice." }] }, { agent: "Reviewer" });
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes[0].agent.name, "Reviewer");
});

test("the name is asked for once; without it the agent works on as Agent, and a token that isn't valid is nobody", async (t) => {
  const tokens = ["Mine", "Other"].map((name) => ({ name, ...newToken() })), s = await site(t, tokens), err = console.error;
  console.error = () => {};
  t.after(() => { console.error = err; });
  for (let i = 0; i < 3; i++) assert.equal((await s.person(tokens[0].token)).agent.name, "Mine");
  assert.deepEqual(s.asked, { names: 1, whoami: 3 });
  s.service.down = true;
  const p = await s.person(tokens[1].token);
  assert.equal(p.agent.name, null);
  s.service.down = false;
  assert.equal((await s.person(tokens[1].token)).agent.name, "Other");
  assert.equal((await s.person(newToken().token)).user, null);
  assert.equal((await s.person(newToken().token, {})).user, null);
  const w = hosted(t), ann = w.person("ann"), id = await ann.doc("Notes", "One.\n"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "http://localhost" });
  await call(mcp, { ...p, supabase: ann.ctx.supabase }, "edit_doc", { id, edits: [{ find: "One.", replace: "Two." }] });
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes[0].agent.name, "Agent");
});

test("what agents are told is so, and nothing is offered that is always refused", async (t) => {
  const w = hosted(t), ann = w.person("ann"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const ask = async (method) => (await mcp.handle({ jsonrpc: "2.0", id: 1, method, params: {} }, ctx)).json.result;
  const list = (await ask("tools/list")).tools.map((x) => x.name), { instructions } = await ask("initialize");
  for (const no of ["import_design", "import_deck", "sync_design_system", "open_url", "create_code"]) { assert.ok(!list.includes(no), no); assert.ok((await call(mcp, ctx, no, {})).error, no); }
  for (const [, name] of instructions.matchAll(/\b([a-z]+_[a-z_]+)\b/g)) assert.ok(list.includes(name), `${name} is named and there`);
  // base: refused without it, taken with the one that was read, though nothing is remembered in between.
  const id = await ann.doc("Notes", "One.\n"), read = await call(mcp, ctx, "get_doc", { id }), base = /base: (\S+)/.exec(read.text)[1];
  const blind = await call(mcp, ctx, "write_doc", { id, markdown: "Two.\n" });
  assert.ok(blind.error, blind.text);
  const r = await call(mcp, ctx, "write_doc", { id, markdown: "Two.\n", base });
  assert.ok(!r.error, r.text);
  const file = await call(mcp, ctx, "export_artifact", { id, format: "md" });
  assert.match(file.text, /https:\/\/site\.example\/api\/artifacts\//);
});
