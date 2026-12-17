// Delete account (site/lib/supabase/account.mjs): the person's files, renders (trash included), agent tokens and
// auth user all go, and someone else's stay exactly as they were.
//
// Runs against the local Supabase: `supabase start`, then `node --test supabase/tests/`. Nothing is printed.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const require = createRequire(path.join(REPO, "site", "package.json"));
const { createClient } = require("@supabase/supabase-js");
const { BUCKET } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));
const { deleteAccount } = await import(path.join(REPO, "site", "lib", "supabase", "account.mjs"));
const { newToken } = await import(path.join(REPO, "site", "lib", "supabase", "agent.mjs"));

function localEnv() {
  if (process.env.SUPABASE_URL && process.env.SUPABASE_ANON_KEY && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
  }
  const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const j = JSON.parse(out.slice(out.indexOf("{")));
  return { url: j.API_URL, anon: j.ANON_KEY, service: j.SERVICE_ROLE_KEY };
}

const env = localEnv();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(env.url, env.service, opts);
const run = crypto.randomBytes(4).toString("hex");
const made = [];

async function person(tag) {
  const email = `${tag}-${run}@test.openrender.local`;
  const password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  made.push(data.user.id);
  const client = createClient(env.url, env.anon, opts);
  const s = await client.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  return { client, id: data.user.id };
}

// A render, a trashed render, two files at different depths and a token.
async function fill(p) {
  const live = await p.client.from("renders").insert({ kind: "doc", title: "live" }).select("id").single();
  const old = await p.client.from("renders").insert({ kind: "design", title: "trashed" }).select("id").single();
  assert.ifError(live.error || old.error);
  await p.client.from("renders").update({ deleted_at: new Date().toISOString() }).eq("id", old.data.id);
  // A file the render lists (mixed case, as the host keeps it) and two it doesn't, one of them nested.
  await p.client.from("renders").update({ content: { files: {}, blobs: { "assets/Deep/C.png": { size: 4 } } } }).eq("id", live.data.id);
  for (const f of [`${p.id}/${live.data.id}/assets/a.png`, `${p.id}/${old.data.id}/assets/deep/b.png`, `${p.id}/${live.data.id}/assets/Deep/C.png`]) {
    const up = await p.client.storage.from(BUCKET).upload(f, Buffer.from([137, 80, 78, 71]), { contentType: "image/png" });
    assert.ifError(up.error);
  }
  const { token, hash, prefix } = newToken();
  const t = await p.client.from("agent_tokens").insert({ name: "laptop", token_hash: hash, prefix });
  assert.ifError(t.error);
  return { live: live.data.id, old: old.data.id, token };
}

const count = async (table, owner) => (await admin.from(table).select("id", { count: "exact", head: true }).eq("owner_id", owner)).count;
async function files(prefix) {
  const out = [];
  const { data } = await admin.storage.from(BUCKET).list(prefix, { limit: 1000 });
  for (const e of data || []) e.id ? out.push(`${prefix}/${e.name}`) : out.push(...(await files(`${prefix}/${e.name}`)));
  return out;
}

let A, B, a, b;
before(async () => {
  A = await person("del-a");
  B = await person("del-b");
  a = await fill(A);
  b = await fill(B);
});

after(async () => {
  for (const id of made) await admin.auth.admin.deleteUser(id).catch(() => {});
});

test("delete account removes the person's files, renders, tokens and sign-in, and nobody else's", async () => {
  assert.equal(await count("renders", A.id), 2);
  assert.equal((await files(A.id)).length, 3);

  const out = await deleteAccount(admin, A.id);
  assert.equal(out.files, 3, "every file, nested and mixed case too");

  assert.equal(await count("renders", A.id), 0, "renders gone, the trash included");
  assert.equal(await count("agent_tokens", A.id), 0, "tokens gone");
  assert.deepEqual(await files(A.id), [], "bucket folder empty");
  const u = await admin.auth.admin.getUserById(A.id);
  assert.ok(u.error || !u.data.user, "auth user gone");

  const again = await A.client.from("renders").select("id");
  assert.ok(again.error || again.data.length === 0, "the old session reaches nothing");
  const agent = createClient(env.url, env.anon, { ...opts, global: { headers: { "x-openrender-token": a.token } } });
  const who = await agent.rpc("agent_whoami");
  assert.ok(who.error || !who.data || (Array.isArray(who.data) && !who.data.length), "the old token is nobody");

  assert.equal(await count("renders", B.id), 2, "B's renders untouched");
  assert.equal(await count("agent_tokens", B.id), 1, "B's token untouched");
  assert.equal((await files(B.id)).length, 3, "B's files untouched");
  const mine = await B.client.from("renders").select("id").eq("id", b.live);
  assert.equal(mine.data.length, 1, "B still opens their render");
});

test("delete account only takes a user id", async () => {
  await assert.rejects(deleteAccount(admin, ""), /not a user id/);
  await assert.rejects(deleteAccount(admin, "../x"), /not a user id/);
  await assert.rejects(deleteAccount(admin, `${B.id}/`), /not a user id/);
  assert.equal((await files(B.id)).length, 3);
});
