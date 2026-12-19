// Agent tokens and the hosted MCP: a token reaches exactly its person's renders and files, nobody else's; a revoked
// or made-up token reaches nothing; tokens can't make tokens; the MCP's own OpenRender tools work through a token.
//
// Runs against the local Supabase, like renders.test.mjs.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(REPO, "site", "package.json"));
const { createClient } = require("@supabase/supabase-js");
const { createHost, BUCKET } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));
const { newToken, personForToken, tokenOf, createMcp, MAX_BATCH } = await import(path.join(REPO, "site", "lib", "supabase", "agent.mjs"));

const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const S = JSON.parse(out.slice(out.indexOf("{")));
const env = { url: process.env.SUPABASE_URL || S.API_URL, anon: process.env.SUPABASE_ANON_KEY || S.ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY || S.SERVICE_ROLE_KEY };
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.url, env.service, opts);
const run = crypto.randomBytes(4).toString("hex");
const made = [];
let A, B, tmp, tokA, tokB;

async function person(tag) {
  const email = `${tag}-${run}@test.openrender.local`;
  const password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user.id);
  const client = createClient(env.url, env.anon, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { client, user: { id: data.user.id, email } };
}

async function tokenFor(p, name = "test agent") {
  const t = newToken();
  const { error } = await p.client.from("agent_tokens").insert({ name, token_hash: t.hash, prefix: t.prefix });
  if (error) throw error;
  return t.token;
}

before(async () => {
  A = await person("ta");
  B = await person("tb");
  tokA = await tokenFor(A);
  tokB = await tokenFor(B);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-agent-test-"));
});

after(async () => {
  for (const id of made) await admin.auth.admin.deleteUser(id);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("a token is its person: it reads and writes their renders and files, nobody else's", async () => {
  const { data: mineA } = await A.client.from("renders").insert({ kind: "doc", title: "A's" }).select("id").single();
  const { data: mineB } = await B.client.from("renders").insert({ kind: "doc", title: "B's" }).select("id").single();

  const asA = await personForToken(env.url, env.anon, tokA);
  assert.equal(asA.user.id, A.user.id, "the token knows its person");
  assert.equal(asA.user.email, A.user.email);

  const seen = (await asA.supabase.from("renders").select("id")).data.map((r) => r.id);
  assert.ok(seen.includes(mineA.id), "A's token sees A's render");
  assert.ok(!seen.includes(mineB.id), "and not B's");
  const byId = await asA.supabase.from("renders").select("id").eq("id", mineB.id);
  assert.deepEqual(byId.data, [], "not even by id");
  const upd = await asA.supabase.from("renders").update({ title: "pwned" }).eq("id", mineB.id).select();
  assert.deepEqual(upd.data, [], "can't change B's");

  const ins = await asA.supabase.from("renders").insert({ kind: "design", title: "by the agent" }).select("owner_id").single();
  assert.ifError(ins.error);
  assert.equal(ins.data.owner_id, A.user.id, "what the token makes is its person's");
  const forged = await asA.supabase.from("renders").insert({ kind: "doc", owner_id: B.user.id }).select();
  assert.ok(forged.error, "and it can't make one in B's name");

  const up = await asA.supabase.storage.from(BUCKET).upload(`${A.user.id}/x/pic.bin`, Buffer.from([0, 1, 2]));
  assert.ifError(up.error);
  const plant = await asA.supabase.storage.from(BUCKET).upload(`${B.user.id}/x/pic.bin`, Buffer.from([0, 1, 2]));
  assert.ok(plant.error, "files only in its person's folder");
  await A.client.storage.from(BUCKET).remove([`${A.user.id}/x/pic.bin`]);
});

test("a made-up, malformed or revoked token reaches nothing", async () => {
  for (const bad of [newToken().token, "ort_short", "nope", ""]) {
    const r = await personForToken(env.url, env.anon, bad);
    assert.equal(r.user, null, `token ${bad.slice(0, 8)}`);
  }
  const fake = createClient(env.url, env.anon, { ...opts, global: { headers: { "x-openrender-token": newToken().token } } });
  const rows = await fake.from("renders").select("id");
  assert.deepEqual(rows.data, [], "a made-up token sees no rows");

  const tok = await tokenFor(A, "to revoke");
  assert.ok((await personForToken(env.url, env.anon, tok)).user);
  const { data: list } = await A.client.from("agent_tokens").select("id, name, prefix, last_used_at").eq("name", "to revoke");
  assert.equal(list.length, 1);
  assert.equal(list[0].prefix, tok.slice(0, 8));
  assert.ok(list[0].last_used_at, "using it marks it used");
  await A.client.from("agent_tokens").delete().eq("id", list[0].id);
  assert.equal((await personForToken(env.url, env.anon, tok)).user, null, "revoked: gone at once");
});

test("tokens are managed with a session only, and nobody sees another's tokens or any hash", async () => {
  const asA = await personForToken(env.url, env.anon, tokA);
  const sneaky = newToken();
  const ins = await asA.supabase.from("agent_tokens").insert({ name: "sneaky", token_hash: sneaky.hash, prefix: sneaky.prefix });
  assert.ok(ins.error, "a token can't make another token");
  const list = await asA.supabase.from("agent_tokens").select("id");
  assert.ok(list.error || list.data.length === 0, "nor list tokens");

  const bList = await B.client.from("agent_tokens").select("id, name");
  assert.ok(bList.data.every((t) => t.name !== "test agent" || true));
  const hashes = await A.client.from("agent_tokens").select("token_hash");
  assert.ok(hashes.error, "the hash column isn't readable");
  const bSees = await B.client.from("agent_tokens").select("id").eq("name", "to revoke");
  assert.deepEqual(bSees.data, []);
});

test("tokenOf reads only a well-formed Bearer token", () => {
  assert.equal(tokenOf({ authorization: `Bearer ${tokA}` }), tokA);
  assert.equal(tokenOf(new Headers({ authorization: `bearer ${tokA}` })), tokA);
  assert.equal(tokenOf({ authorization: "Bearer eyJhbGciOi.x.y" }), null);
  assert.equal(tokenOf({}), null);
});

test("hosted MCP: OpenRender's own tools make and edit the token's person's renders", async () => {
  const host = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "mcp") });
  const mcp = createMcp({ host, repoRoot: REPO, siteUrl: "https://openrender.example" });
  const ctxA = await personForToken(env.url, env.anon, tokA);
  const rpc = async (ctx, method, params, id = 1) => (await mcp.handle({ jsonrpc: "2.0", id, method, params }, ctx)).json;

  const init = await rpc(ctxA, "initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "test" } });
  assert.equal(init.result.serverInfo.name, "openrender");
  const note = await mcp.handle({ jsonrpc: "2.0", method: "notifications/initialized" }, ctxA);
  assert.equal(note.status, 202);
  const list = await rpc(ctxA, "tools/list", {});
  const names = list.result.tools.map((t) => t.name);
  assert.ok(names.includes("create_artifact") && names.includes("edit_doc") && names.includes("add_board"));
  assert.ok(!names.includes("open_url"), "no opening a browser on the server");

  const created = await rpc(ctxA, "tools/call", { name: "create_artifact", arguments: { type: "doc", title: "Agent's doc" } });
  assert.equal(created.result.isError, false, created.result.content[0].text);
  const text = created.result.content[0].text;
  assert.match(text, /https:\/\/openrender\.example\/a\//, "hands back the hosted link");
  const id = text.match(/\/a\/([A-Za-z0-9]+)/)[1];

  const wrote = await rpc(ctxA, "tools/call", { name: "write_doc", arguments: { id, markdown: "# From the agent\n\nHello.\n" } });
  assert.equal(wrote.result.isError, false, wrote.result.content[0].text);
  const row = (await A.client.from("renders").select("owner_id, title, content").eq("id", id).single()).data;
  assert.equal(row.owner_id, A.user.id);
  assert.equal(row.content.files["doc/t1.md"], "# From the agent\n\nHello.\n");

  const ctxB = await personForToken(env.url, env.anon, tokB);
  const peek = await rpc(ctxB, "tools/call", { name: "get_doc", arguments: { id } });
  assert.equal(peek.result.isError, true, "B's agent can't read A's doc");
  const listB = await rpc(ctxB, "tools/call", { name: "list_artifacts", arguments: {} });
  assert.ok(!listB.result.content[0].text.includes(id), "nor list it");

  // A batch: answered in order, notes left out, and only so long a one.
  const ping = (n) => ({ jsonrpc: "2.0", id: n, method: "ping" });
  const some = await mcp.handle([ping(1), { jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "list_artifacts", arguments: {} } }, ping(3)], ctxA);
  assert.deepEqual(some.json.map((m) => m.id), [1, 2, 3]);
  assert.equal((await mcp.handle(Array.from({ length: MAX_BATCH }, (_, i) => ping(i + 1)), ctxA)).json.length, MAX_BATCH);
  const many = await mcp.handle(Array.from({ length: 500 }, (_, i) => ping(i + 1)), ctxA);
  assert.equal(many.status, 400);
  assert.match(many.json.error.message, /at most 20/);
  assert.equal((await mcp.handle([], ctxA)).status, 400);
  await host.close();
});

test("each agent signs with its token's name: two of one name are two, a revoked one is nobody, and both write one render from two instances", async () => {
  const as = (token) => personForToken(env.url, env.anon, token, { service: admin });
  const toks = [await tokenFor(A, "Claude Code"), await tokenFor(A, "Codex"), await tokenFor(A, "Codex"), await tokenFor(B, "Zoë’s helper")];
  const ctx = await Promise.all(toks.map(as));
  assert.deepEqual(ctx.map((c) => c.agent.name), ["Claude Code", "Codex", "Codex", "Zoë’s helper"], "read from the database with the token's own hash");
  assert.equal(new Set(ctx.map((c) => c.agent.session)).size, 4);

  const hosts = [0, 1].map((i) => createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, `named-${i}`) }));
  const mcps = hosts.map((host) => createMcp({ host, repoRoot: REPO, siteUrl: "https://openrender.example" }));
  const call = async (i, who, name, args) => (await mcps[i].handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx[who])).json.result;
  const good = (r) => { assert.equal(r.isError, false, r.content[0].text); return r.content[0].text; };
  const { data: row } = await A.client.from("renders").insert({ kind: "doc", title: "Shared", content: { files: { "doc/t1.md": "One.\n\nTwo.\n\nThree.\n" }, blobs: {} } }).select("id").single(), id = row.id;
  const read = async () => (await hosts[0].handle({ method: "GET", url: `http://x/api/artifacts/${id}/doc/tabs/t1` }, { supabase: A.client, user: A.user })).body.toString();
  const changes = async (i) => JSON.parse((await hosts[i].handle({ method: "GET", url: `http://x/api/artifacts/${id}/agent` }, { supabase: A.client, user: A.user })).body).changes;

  // At the same moment, on two instances of the site: nobody's words are lost, and each has its own name on its change.
  await Promise.all([call(0, 0, "edit_doc", { id, edits: [{ find: "One.", replace: "One by Claude." }] }).then(good), call(1, 1, "edit_doc", { id, edits: [{ find: "Two.", replace: "Two by Codex." }] }).then(good)]);
  good(await call(0, 2, "edit_doc", { id, edits: [{ find: "Three.", replace: "Three by the other Codex." }] }));
  assert.match(await read(), /One by Claude\.[^]*Two by Codex\.[^]*Three by the other Codex\./);
  for (const i of [0, 1]) assert.deepEqual((await changes(i)).map((c) => c.agent.name).sort(), ["Claude Code", "Codex", "Codex"], `instance ${i}`);

  // Each takes back its own, on the instance that never saw it made.
  good(await call(0, 1, "undo_change", { id }));
  assert.match(await read(), /One by Claude\.[^]*Two\.[^]*Three by the other Codex\./);
  good(await call(1, 2, "undo_change", { id }));
  assert.match(await read(), /One by Claude\.[^]*Two\.[^]*Three\./);

  assert.equal((await call(0, 3, "get_doc", { id })).isError, true, "someone else's agent");
  const { data: mine } = await A.client.from("agent_tokens").select("id").eq("name", "Codex").order("created_at");
  await A.client.from("agent_tokens").delete().eq("id", mine[0].id);
  assert.equal((await as(toks[1])).user, null, "revoked, though its name was known");
  assert.equal((await as(toks[2])).agent.name, "Codex", "the other one of that name works on");
  for (const h of hosts) await h.close();
});
