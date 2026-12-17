// Passwordless sign-in: the email link (supabase/templates/magic-link.html) goes straight to the site's callback with
// a token_hash, so it signs in from any browser or device, once, for a new address and an existing one alike.
//
// Runs against the local Supabase, which delivers mail to Mailpit (config.toml [inbucket]).

import test, { after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(REPO, "site", "package.json"));
const { createClient } = require("@supabase/supabase-js");
const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const S = JSON.parse(out.slice(out.indexOf("{")));
const MAIL = (S.INBUCKET_URL || S.MAILPIT_URL || "http://127.0.0.1:55424").replace(/\/$/, "");
const opts = { auth: { persistSession: false, autoRefreshToken: false, flowType: "implicit" } };
const admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, opts);
const SITE = "http://localhost:3000/api/auth/callback?next=%2Fconnect";
const made = [];

after(async () => { for (const id of made) await admin.auth.admin.deleteUser(id); });

async function linkFor(email) {
  for (let i = 0; i < 20; i++) {
    const list = await (await fetch(`${MAIL}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)).json();
    const m = list.messages?.[0];
    if (m) {
      const full = await (await fetch(`${MAIL}/api/v1/message/${m.ID}`)).json();
      const href = /href="([^"]+token_hash[^"]+)"/.exec(full.HTML)?.[1];
      return { subject: full.Subject, link: href && href.replace(/&amp;/g, "&") };
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no mail for ${email}`);
}

async function signInByLink(email) {
  const asker = createClient(S.API_URL, S.ANON_KEY, opts);
  const { error } = await asker.auth.signInWithOtp({ email, options: { emailRedirectTo: SITE, shouldCreateUser: true } });
  assert.ifError(error);
  const { subject, link } = await linkFor(email);
  assert.equal(subject, "Your OpenRender sign-in link");
  const u = new URL(link);
  assert.equal(u.origin + u.pathname, "http://localhost:3000/api/auth/callback", "straight to the site, no detour");
  assert.equal(u.searchParams.get("next"), "/connect", "keeps next");
  assert.equal(u.searchParams.get("type"), "email");
  // What /api/auth/callback does with it, from a different client than the one that asked:
  const other = createClient(S.API_URL, S.ANON_KEY, opts);
  const v = await other.auth.verifyOtp({ token_hash: u.searchParams.get("token_hash"), type: "email" });
  assert.ifError(v.error);
  assert.equal(v.data.user.email, email);
  made.push(v.data.user.id);
  const again = await createClient(S.API_URL, S.ANON_KEY, opts).auth.verifyOtp({ token_hash: u.searchParams.get("token_hash"), type: "email" });
  assert.ok(again.error, "a link works once");
}

test("a new address gets an account from its first link", async () => {
  await signInByLink(`new-${crypto.randomBytes(4).toString("hex")}@test.openrender.local`);
});

test("an existing account (one made with a password before) gets in by link", async () => {
  const email = `old-${crypto.randomBytes(4).toString("hex")}@test.openrender.local`;
  const { data, error } = await admin.auth.admin.createUser({ email, password: crypto.randomBytes(12).toString("hex"), email_confirm: true });
  assert.ifError(error);
  made.push(data.user.id);
  await signInByLink(email);
});
