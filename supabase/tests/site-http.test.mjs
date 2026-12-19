// The running site, asked over HTTP as a browser would: its headers, where ?next= leads, the sign-in link's checks and
// limits, whose account a link opens, the token cap and the daily Trash job.
//
// Needs the local Supabase and the site: SITE_URL=http://localhost:3000 [CRON_SECRET=...] node --test supabase/tests/*.test.mjs
// (skipped without SITE_URL).

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import crypto from "node:crypto";
import vm from "node:vm";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const SITE = (process.env.SITE_URL || "").replace(/\/$/, "");
const skip = !SITE && "set SITE_URL to the running site";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const run = crypto.randomBytes(4).toString("hex");
const made = [];
let admin;

// A browser's cookie jar, near enough: names and values.
function browser() {
  const jar = new Map();
  return {
    jar,
    async go(url, { method = "GET", form, json, headers = {} } = {}) {
      const r = await fetch(SITE + url, {
        method, redirect: "manual", body: form ? new URLSearchParams(form) : json ? JSON.stringify(json) : undefined,
        headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(json ? { "content-type": "application/json" } : {}), ...headers },
      });
      for (const c of r.headers.getSetCookie()) {
        const [, k, v] = /^([^=]+)=([^;]*)/.exec(c);
        if (!v || /max-age=0/i.test(c)) jar.delete(k); else jar.set(k, v);
      }
      const to = r.headers.get("location");
      return { status: r.status, to: to ? new URL(to, SITE) : null, headers: r.headers, text: await r.text() };
    },
  };
}
const address = (tag) => `${tag}-${run}@test.openrender.local`;
async function link(email) {
  const { data, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  if (!made.includes(data.user.id)) made.push(data.user.id);
  return `/api/auth/callback?token_hash=${data.properties.hashed_token}&type=email`;
}

before(() => {
  if (skip) return;
  const require = createRequire(path.join(REPO, "site", "package.json"));
  const { createClient } = require("@supabase/supabase-js");
  const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const S = JSON.parse(out.slice(out.indexOf("{")));
  admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
});
after(async () => {
  for (const id of made) await admin.auth.admin.deleteUser(id);
  if (!admin) return;
  const b = admin.storage.from("render-assets");
  for (const what of ["link-ip", "link-email"]) for (const d of (await b.list(`.limits/${what}`)).data || []) {
    const { data } = await b.list(`.limits/${what}/${d.name}`);
    if (data.length) await b.remove(data.map((f) => `.limits/${what}/${d.name}/${f.name}`));
  }
});

test("every answer carries the security headers", { skip }, async () => {
  const me = browser();
  await me.go(await link(address("h")));
  for (const p of ["/", "/signin", "/local", "/renders", "/connect", "/nope", "/viewer/ui.js", "/viewer/thumb.html", "/robots.txt", "/a/nope"]) {
    const h = (await me.go(p)).headers;
    assert.equal(h.get("x-content-type-options"), "nosniff", p);
    assert.equal(h.get("referrer-policy"), "strict-origin-when-cross-origin", p);
    assert.equal(h.get("x-frame-options"), "SAMEORIGIN", p);
    assert.match(h.get("content-security-policy") || "", /frame-ancestors 'self'; base-uri 'self'; object-src 'none'/, p);
    assert.equal(/form-action/.test(h.get("content-security-policy")), p !== "/a/nope", p);
  }
  // The API sends files too, and a header of the site's here would replace the sandbox a file comes with.
  for (const p of ["/api/info", "/api/artifacts"]) {
    const h = (await me.go(p)).headers;
    assert.equal(h.get("x-content-type-options"), "nosniff", p);
    assert.equal(h.get("content-security-policy"), null, p);
  }
  // A board's own files load in frames without an origin, so nothing here may stop that.
  const made1 = JSON.parse((await me.go("/api/artifacts", { method: "POST", json: { type: "design" } })).text);
  const page = await me.go(`/a/${made1.id}`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'self'/);
  const file = await me.go(`/a/${made1.id}/files/project/canvas.json`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get("x-frame-options"), null);
  assert.equal(file.headers.get("x-content-type-options"), "nosniff");
});

test("signed in, /signin?next= never leaves the site: the page's own script and the server agree", { skip }, async () => {
  const { text } = await browser().go("/signin");
  const script = [...text.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes("authed"));
  assert.ok(script, "the head script is in the page");
  const cookie = /\(\?:\^\|;\\s\*\)([\w-]+)\(/.exec(script)[1];
  const ask = (search) => {
    let to = null;
    vm.runInNewContext(script, {
      URL, URLSearchParams, document: { cookie: `${cookie}.0=x`, documentElement: { classList: { add() {} } } },
      location: { pathname: "/signin", search, replace: (v) => { to = v; } },
    });
    return new URL(to, `${SITE}/signin`);
  };
  for (const n of ["/%09/evil.com", "/%0A/evil.com", "/%0D/evil.com", "/%5Cevil.com", "//evil.com", "/%5C%5Cevil.com", "https://evil.com", "javascript:alert(1)", "%09//evil.com", "/.//evil.com", ""]) {
    const to = ask(`?next=${n}`);
    assert.equal(to.origin + to.pathname, `${SITE}/renders`, n);
  }
  assert.equal(ask("?next=/connect").pathname, "/connect");
  assert.equal(ask("").pathname, "/renders");
  const r = await browser().go(`${await link(address("n"))}&next=/%09/evil.com`);
  assert.equal(r.to.href, `${SITE}/renders`);
});

test("the sign-in link: only from the site's own card, a real address, and only so many", { skip }, async () => {
  const b = browser();
  const post = (email, origin, ip = `10.1.${parseInt(run.slice(0, 2), 16)}.1`) => b.go("/api/auth/magic", { method: "POST", form: { email, next: "/connect" }, headers: { "x-real-ip": ip, ...(origin ? { origin } : {}) } });
  const said = (r) => r.to.searchParams.get("error") || (r.to.searchParams.has("sent") ? "sent" : "");
  assert.equal(said(await post(address("m"), null)), "failed", "a script");
  assert.equal(said(await post(address("m"), "https://evil.example")), "failed", "another site");
  assert.equal(said(await post("nope", SITE)), "bad_email");
  assert.equal(said(await post("", SITE)), "missing_fields");
  // The connection's limit, whoever the addresses are for. (The local mailer has its own small quota: what it says
  // isn't asked here, only that the limit comes after eight.)
  const got = [];
  for (let i = 0; i < 10; i++) got.push(await post(address(`m${i}`), SITE));
  assert.deepEqual(got.slice(8).map(said), ["rate_limited", "rate_limited"]);
  assert.equal(said(got[0]), "sent", "the first one goes out");
  assert.equal(got[0].to.searchParams.get("next"), "/connect");
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  const mine = data.users.filter((u) => new RegExp(`^m\\d+-${run}@`).test(u.email));
  made.push(...mine.map((u) => u.id));
  assert.ok(mine.length <= 8, "no accounts past the limit");
});

test("a link for another account says whose it is now; a spent one says you're still you", { skip }, async () => {
  const me = browser();
  const a = await me.go(`${await link(address("a"))}&next=/connect`);
  assert.equal(a.to.pathname, "/connect", "signing in goes where you were heading");
  const other = await link(address("b"));
  const r = await me.go(`${other}&next=/connect`);
  assert.equal(r.to.pathname + r.to.search, "/renders?account=switched&next=%2Fconnect");
  const page = await me.go(r.to.pathname + r.to.search);
  assert.match(page.text, /signed you in as/);
  assert.ok(page.text.includes(address("b")));
  const spent = await me.go(other);
  assert.equal(spent.to.pathname + spent.to.search, "/renders?account=same");
  assert.match((await me.go("/renders?account=same")).text, /still signed in as/);
  const again = await me.go(await link(address("b")));
  assert.equal(again.to.pathname + again.to.search, "/renders", "your own new link says nothing");
});

test("tokens stop at 25, a long MCP batch is refused, and a render gone from the Trash says so", { skip }, async () => {
  const me = browser();
  await me.go(await link(address("t")));
  let token;
  for (let i = 0; i < 25; i++) { const r = await me.go("/api/tokens", { method: "POST", json: { name: `t${i}` } }); assert.equal(r.status, 201, r.text); token = JSON.parse(r.text).token; }
  const over = await me.go("/api/tokens", { method: "POST", json: { name: "one more" } });
  assert.equal(over.status, 409);
  assert.match(JSON.parse(over.text).error, /Revoke one/);
  const batch = await browser().go("/api/mcp", { method: "POST", json: Array.from({ length: 21 }, (_, i) => ({ jsonrpc: "2.0", id: i, method: "ping" })), headers: { authorization: `Bearer ${token}` } });
  assert.equal(batch.status, 400);
  for (const what of ["restore", "purge"]) assert.equal((await me.go(`/api/renders/nothere/${what}`, { method: "POST", headers: { accept: "application/json" } })).status, 404);
});

test("the daily Trash job runs only with its secret", { skip }, async () => {
  for (const headers of [{}, { authorization: "Bearer nope" }, { authorization: "Bearer undefined" }, { authorization: "Bearer " }]) assert.equal((await browser().go("/api/cron/trash", { headers })).status, 401);
  if (!process.env.CRON_SECRET) return;
  const r = await browser().go("/api/cron/trash", { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
  assert.equal(r.status, 200, r.text);
  assert.equal(JSON.parse(r.text).ok, true);
});
