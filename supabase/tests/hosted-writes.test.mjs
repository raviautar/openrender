// Two server instances over one database, as the hosted site runs: an agent's stale write, files kept after they were
// replaced or deleted, a doc typed in two tabs at once, and a dashboard's drafts, each seen from the other instance.
//
// Needs the local Supabase (supabase/README.md): node --test supabase/tests/hosted-writes.test.mjs

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const { createClient, isAuthRetryableFetchError } = createRequire(path.join(REPO, "site", "package.json"))("@supabase/supabase-js");
const { createHost, BUCKET } = await import(path.join(REPO, "site", "lib", "supabase", "host.mjs"));
const { newToken, personForToken, createMcp } = await import(path.join(REPO, "site", "lib", "supabase", "agent.mjs"));
const { calmAuth, claimsSoon } = await import(path.join(REPO, "site", "lib", "supabase", "claims.mjs"));
const { createSync } = await import(path.join(REPO, "viewer", "doc-sync.js"));
const { createHistory } = await import(path.join(REPO, "viewer", "doc-history.js"));
const { parseDoc, serializeDoc } = await import(path.join(REPO, "viewer", "doc-md.js"));

const S = (() => { const out = execFileSync("supabase", ["status", "-o", "json"], { cwd: REPO, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); return JSON.parse(out.slice(out.indexOf("{"))); })();
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(S.API_URL, S.SERVICE_ROLE_KEY, opts), client = createClient(S.API_URL, S.ANON_KEY, opts);
let user, ctx, agent, tmp, one, two;

before(async () => {
  const email = `hw-${crypto.randomBytes(4).toString("hex")}@test.openrender.local`, password = crypto.randomBytes(12).toString("hex");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  assert.ifError((await client.auth.signInWithPassword({ email, password })).error);
  user = { id: data.user.id, email, name: "Mo" };
  ctx = { supabase: client, user };
  const t = newToken();
  assert.ifError((await client.from("agent_tokens").insert({ name: "agent", token_hash: t.hash, prefix: t.prefix })).error);
  agent = await personForToken(S.API_URL, S.ANON_KEY, t.token);
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "or-writes-"));
  one = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "one") });
  two = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "two") });
});
after(async () => {
  await one?.close(); await two?.close();
  if (user) await admin.auth.admin.deleteUser(user.id);
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

const ask = async (host, method, url, body, who = ctx) => {
  const bytes = Buffer.isBuffer(body);
  const r = await host.handle({ method, url: `http://localhost:3000${url}`, headers: body && !bytes ? { "content-type": "application/json" } : {}, body: body == null ? null : bytes ? body : Buffer.from(JSON.stringify(body)) }, who);
  let data = null;
  try { data = JSON.parse(r.body.toString()); } catch {}
  return { status: r.status, body: r.body, data };
};
const ok = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${r.body.toString().slice(0, 300)}`); return r.data; };
const row = async (id) => (await client.from("renders").select("content, rev").eq("id", id).single()).data;
const mcpOn = (host) => {
  const mcp = createMcp({ host, repoRoot: REPO, siteUrl: "https://openrender.example" });
  return async (name, args) => { const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, agent)).json; assert.ok(r.result, JSON.stringify(r)); return { bad: r.result.isError, text: r.result.content.map((c) => c.text || "").join("\n") }; };
};
const baseIn = (text) => /^\s*"?base"?: "?([\w-]+)/m.exec(text)?.[1];

test("an agent's write over words typed since its read is refused, read and written on one instance or on two", async () => {
  for (const [reads, writes, how] of [[one, one, "one instance"], [one, two, "two instances"]]) {
    const d = await one.create(client, user, { kind: "doc", title: "Plan" }), tab = `/api/artifacts/${d.id}/doc/tabs/t1`;
    const read = mcpOn(reads), write = mcpOn(writes);
    const t = ok(await ask(one, "GET", tab), "tab");
    ok(await ask(one, "PUT", tab, { markdown: "# Plan\n\nOne.\n", base: t.hash }), "typed");
    const base = baseIn((await read("get_doc", { id: d.id })).text);
    assert.ok(base, "a read prints its base");
    const now = ok(await ask(two, "GET", tab), "tab again");
    ok(await ask(two, "PUT", tab, { markdown: "# Plan\n\nOne. Mine.\n", base: now.hash }), "typed meanwhile, elsewhere");
    for (const args of [{ base }, {}]) {
      const no = await write("write_doc", { id: d.id, markdown: "# Agent\n", ...args });
      assert.ok(no.bad && /Nothing was written/.test(no.text), `${how} ${JSON.stringify(args)}: ${no.text}`);
    }
    assert.match((await row(d.id)).content.files["doc/t1.md"], /Mine/, how);
    const fresh = baseIn((await read("get_doc", { id: d.id })).text);
    const yes = await write("write_doc", { id: d.id, markdown: "# Plan\n\nOne. Mine. Agent.\n", base: fresh });
    assert.equal(yes.bad, false, yes.text);
    assert.match((await row(d.id)).content.files["doc/t1.md"], /Mine\. Agent/);

    // The same for a file written by its path.
    const g = await one.create(client, user, { kind: "design", title: "Boards" });
    const board = await write("add_board", { id: g.id, name: "Home", html: "<!doctype html><h1>Hi</h1>\n", w: 390, h: 300 });
    assert.equal(board.bad, false, board.text);
    const fb = baseIn((await read("read_file", { id: g.id, path: "project/Home.dc.html" })).text);
    assert.ok(fb, "read_file prints a base");
    ok(await ask(two, "PUT", `/api/artifacts/${g.id}/files/project/Home.dc.html`, Buffer.from("<!doctype html><h1>Mine</h1>\n")), "changed meanwhile");
    const no = await write("write_file", { id: g.id, path: "project/Home.dc.html", content: "<h1>Agent</h1>\n", base: fb });
    assert.ok(no.bad, `${how}: ${no.text}`);
    assert.match((await row(g.id)).content.files["project/Home.dc.html"], /Mine/);

    // A slide.
    const k = await one.create(client, user, { kind: "slides", title: "Deck" }), deck = `/api/artifacts/${k.id}/deck`;
    ok(await ask(one, "POST", `${deck}/ops`, { ops: [{ op: "slide.add", id: "s1", html: "<!doctype html><h1>Hi</h1>\n" }] }), "a slide");
    const sb = baseIn((await read("get_deck", { id: k.id, html: ["s1"] })).text);
    ok(await ask(two, "PUT", `/api/artifacts/${k.id}/files/project/slide-s1.html`, Buffer.from("<!doctype html><h1>Mine</h1>\n")), "typed meanwhile");
    for (const args of [{}, ...(sb ? [{ base: sb }] : [])]) {
      const s1 = await write("write_slide", { id: k.id, slide: "s1", html: "<!doctype html><h1>Agent</h1>\n", ...args });
      assert.ok(s1.bad, `${how} ${JSON.stringify(args)}: ${s1.text}`);
    }
    assert.match((await row(k.id)).content.files["project/slide-s1.html"], /Mine/);

    // And a dashboard's page.
    const p = await one.create(client, user, { kind: "data", title: "Sales" });
    const docs = ok(await ask(one, "GET", `/api/artifacts/${p.id}/dash`), "dash");
    ok(await ask(two, "POST", `/api/artifacts/${p.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Mine</h1>" } }] }), "page changed meanwhile");
    const stale = await write("edit_dashboard", { id: p.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Agent</h1>" }, base: docs.bases["files/index.html"] }] });
    assert.ok(docs.bases["files/index.html"] && stale.bad, `${how}: ${stale.text}`);
    assert.match((await row(p.id)).content.files["project/files/index.html"], /Mine/);
    const then = await write("edit_dashboard", { id: p.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Mine, agent</h1>" }, base: ok(await ask(one, "GET", `/api/artifacts/${p.id}/dash`), "dash").bases["files/index.html"] }] });
    assert.equal(then.bad, false, then.text);
    for (const x of [d, g, k, p]) await one.purge(client, user, x.id);
  }
});

test("a file replaced or deleted by its path is listed and put back from another instance; opening doesn't fetch the kept ones, and they stay few", async () => {
  const d = await one.create(client, user, { kind: "design", title: "Kept" }), at = `/api/artifacts/${d.id}/files`;
  const png = (n, size = 64) => Buffer.concat([Buffer.from([137, 80, 78, 71, 0, 255, n]), crypto.randomBytes(size)]);
  const first = png(1), second = png(2);
  ok(await ask(one, "PUT", `${at}/project/assets/a.png`, first), "a picture");
  ok(await ask(one, "PUT", `${at}/project/assets/a.png`, second), "replaced");
  ok(await ask(one, "PUT", `${at}/project/notes.txt`, Buffer.from("some words")), "words");
  ok(await ask(one, "DELETE", `${at}/project/notes.txt`), "deleted");
  const kept = ok(await ask(two, "GET", `${at}?kept=1`), "the list");
  assert.deepEqual(kept.map((k) => [k.path, k.why]), [["project/notes.txt", "deleted"], ["project/assets/a.png", "replaced"]]);
  for (const k of kept) ok(await ask(two, "POST", `${at}?restore=${k.key}`), `put back ${k.path}`);
  assert.ok((await ask(one, "GET", `/a/${d.id}/files/project/assets/a.png`)).body.equals(first));
  assert.equal((await ask(one, "GET", `/a/${d.id}/files/project/notes.txt`)).body.toString(), "some words");

  // Many big ones: what stays is a few MB, in the row's list and in the bucket.
  for (let i = 0; i < 9; i++) ok(await ask(i % 2 ? one : two, "PUT", `${at}/project/assets/big.png`, png(i, 1500000)), `big ${i}`);
  const blobs = (await row(d.id)).content.blobs, aside = Object.entries(blobs).filter(([k]) => k.startsWith(".kept/"));
  const size = aside.reduce((n, [, b]) => n + b.size, 0);
  assert.ok(aside.length && size < 7 * 1048576, `${aside.length} kept, ${size} bytes`);
  const { data: keys } = await client.storage.from(BUCKET).list(`${user.id}/${d.id}/.kept`, { limit: 100 });
  assert.equal(keys.length, aside.length, "the bucket holds no more than the row names");
  assert.ok(!Object.keys((await row(d.id)).content.files).some((k) => k.startsWith(".kept/")), "none in the row itself, which every open reads");

  // A fresh instance opens it without asking the bucket for any of them.
  const got = [];
  const seen = Object.create(client, { storage: { value: { from: (b) => new Proxy(client.storage.from(b), { get: (t, k) => (k === "download" ? (p, ...a) => { got.push(p); return t.download(p, ...a); } : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }) } } });
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "fresh") });
  for (const p of [`/api/artifacts/${d.id}`, `/api/artifacts/${d.id}/canvas`, `/a/${d.id}/files/project/assets/a.png`, `/api/artifacts/${d.id}/files`]) ok(await ask(fresh, "GET", p, null, { supabase: seen, user }), p);
  assert.ok(got.some((p) => p.endsWith("assets/a.png")));
  assert.deepEqual(got.filter((p) => p.includes("/.kept/")), []);
  // A save from there keeps them.
  ok(await ask(fresh, "POST", `/api/artifacts/${d.id}/comments`, { text: "hi" }), "a save");
  assert.equal(ok(await ask(one, "GET", `${at}?kept=1`), "list").length, aside.length);
  await fresh.close();
  await one.purge(client, user, d.id);
  assert.deepEqual((await client.storage.from(BUCKET).list(`${user.id}/${d.id}`)).data, [], "they go with the render");
});

test("a doc typed in two tabs at once, on two instances, keeps both people's words", async () => {
  const d = await one.create(client, user, { kind: "doc", title: "Together" }), url = `/api/artifacts/${d.id}/doc/tabs/t1`;
  ok(await ask(one, "PUT", url, { markdown: "# Plan\n\nFirst part.\n\nSecond part.\n", base: ok(await ask(one, "GET", url), "tab").hash }), "start");
  let n = 0;
  const withIds = (list) => list.map((b) => ({ ...b, id: b.id || `b${++n}` }));
  const tab = async (host) => {
    const call = async (method, body) => { const r = await ask(host, method, url, body); if (r.status >= 400) throw Object.assign(new Error(r.data?.error), { status: r.status, data: r.data }); return r.data; };
    const E = {
      blocks: [], hist: createHistory(), composing: false, markdown: () => serializeDoc(E.blocks),
      setBlocks(list, { history = null } = {}) { E.blocks = withIds(list); E.hist = history || createHistory(); },
      leave() { return { blocks: E.blocks, history: E.hist }; },
      replaceKeepingCaret(list) { E.blocks = withIds(list); },
    };
    const sync = createSync({ E, withIds, get: () => call("GET"), put: (_, markdown, base) => call("PUT", { markdown, base }) });
    await sync.open("t1");
    return { E, sync, type: (from, to) => { E.blocks = withIds(parseDoc(E.markdown().replace(from, to))); } };
  };
  const a = await tab(one), b = await tab(two);
  for (let round = 0; round < 4; round++) {
    a.type(/First part[^\n]*/, (m) => `${m} a${round}.`);
    b.type(/Second part[^\n]*/, (m) => `${m} b${round}.`);
    const done = await Promise.all([a.sync.save(), b.sync.save()]);
    for (let i = 0; i < 5 && done.includes(false); i++) { done[0] = await a.sync.save(); done[1] = await b.sync.save(); }
    assert.deepEqual(done, [true, true], `round ${round} saved`);
  }
  const md = (await row(d.id)).content.files["doc/t1.md"];
  for (let i = 0; i < 4; i++) for (const w of ["a", "b"]) assert.equal(md.split(`${w}${i}.`).length, 2, `${w}${i} once in:\n${md}`);
  await one.purge(client, user, d.id);
});

test("a dashboard's draft: written, discarded, brought back and saved, each step on another instance", async () => {
  const d = await one.create(client, user, { kind: "data", title: "Drafts" }), at = `/api/artifacts/${d.id}/dash`;
  const page = (text, p = "files/index.html") => ({ writes: [{ op: "set", path: p, data: { text } }] });
  ok(await ask(one, "POST", `${at}/write`, page("<h1>Live</h1>")), "the page");
  const did = ok(await ask(one, "POST", `${at}/drafts`, { kind: "scrollyteller" }), "a draft").id;
  ok(await ask(two, "POST", `${at}/write`, { ...page("<h1>Draft</h1>", `drafts/${did}/files/index.html`), as: "agent", name: "Agent" }), "written into");
  ok(await ask(one, "POST", `${at}/drafts/${did}/discard`, {}), "discarded");
  assert.match(ok(await ask(two, "GET", at), "dash").files["index.html"], /Live/);
  assert.equal((await ask(two, "POST", `${at}/drafts/${did}/save`, {})).status, 404, "gone for now");
  const fresh = createHost({ repoRoot: REPO, tmpRoot: path.join(tmp, "draft") });
  ok(await ask(fresh, "POST", `${at}/drafts/${did}/restore`, {}), "brought back");
  ok(await ask(one, "POST", `${at}/drafts/${did}/save`, {}), "saved");
  assert.match(ok(await ask(two, "GET", at), "dash").files["index.html"], /Draft/);
  const list = ok(await ask(two, "GET", `${at}/versions`), "versions"), vs = Array.isArray(list) ? list : list.versions;
  assert.ok(vs.length >= 2, JSON.stringify(vs));
  ok(await ask(two, "POST", `${at}/versions/${vs[1].id}/restore`, {}), "back to the page from before");
  assert.match(ok(await ask(one, "GET", at), "dash").files["index.html"], /Live/);
  await fresh.close();
  await one.purge(client, user, d.id);
});

test("an agent waiting for a dashboard's report holds nobody up, and hears it from the other instance", async () => {
  const d = await one.create(client, user, { kind: "data", title: "Report" }), at = `/api/artifacts/${d.id}/dash`;
  const w = ok(await ask(one, "POST", `${at}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>Hi</h1>" } }], as: "agent", name: "Agent" }), "a write");
  const t0 = Date.now();
  const waiting = ask(one, "GET", `${at}/report?wait=20`).then((r) => ({ ...r, ms: Date.now() - t0 }));
  await new Promise((r) => setTimeout(r, 300));
  ok(await ask(one, "POST", `/api/artifacts/${d.id}/comments`, { text: "meanwhile" }), "a save on the same instance");
  assert.ok(Date.now() - t0 < 5000, `it went through at once: ${Date.now() - t0} ms`);
  ok(await ask(two, "POST", `${at}/report`, { seq: w.seq, check: { state: "passed", problems: [] }, page: "Hi" }), "the page's report, elsewhere");
  const r = await waiting;
  assert.equal(r.data.fresh, true, JSON.stringify(r.data));
  assert.ok(r.ms < 10000, `${r.ms} ms`);
  await one.purge(client, user, d.id);
});

test("a dashboard reads the person's sheet on an instance that never opened it, as the sheet is now", async () => {
  const s = await one.create(client, user, { kind: "sheet", title: "Numbers" }), d = await one.create(client, user, { kind: "data", title: "Reads it" });
  const cells = (n) => ask(one, "POST", `/api/artifacts/${s.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["n"], [n]] }] });
  ok(await cells(12), "cells");
  ok(await ask(one, "POST", `/api/artifacts/${d.id}/dash/write`, { writes: [{ op: "set", path: "datasets/n", data: { title: "N", source: { kind: "sheet", artifact: s.id } } }] }), "a source");
  const rows = async () => ok(await ask(two, "GET", `/api/artifacts/${d.id}/dash/source/n`), "its rows");
  assert.deepEqual((await rows()).rows, [{ n: 12 }]);
  ok(await cells(99), "changed on the other instance");
  assert.deepEqual((await rows()).rows, [{ n: 99 }]);
  for (const x of [s, d]) await one.purge(client, user, x.id);
});

test("no answer from the database is said as such, never as a bad token", async () => {
  await assert.rejects(personForToken("http://127.0.0.1:9", S.ANON_KEY, newToken().token), (e) => e.status === 503 && /try again/.test(e.message));
  assert.equal((await personForToken(S.API_URL, S.ANON_KEY, newToken().token)).user, null);
});

test("a session that can't be refreshed because nobody answers is no answer soon, not signed out after half a minute", async () => {
  const kept = { at: JSON.stringify({ access_token: "a.b.c", refresh_token: "r", expires_at: 1, expires_in: -1, token_type: "bearer", user: { id: "x" } }) };
  const away = createClient("http://127.0.0.1:9", S.ANON_KEY, { auth: { autoRefreshToken: false, persistSession: true, storageKey: "at", storage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { delete kept[k]; } } } });
  const from = Date.now(), { error } = await claimsSoon(away, 500);
  assert.ok(Date.now() - from < 3000, "it doesn't hang");
  assert.ok(isAuthRetryableFetchError(error));
  assert.ok(kept.at, "the session is kept");
  assert.equal((await claimsSoon(client)).data.claims.sub, user.id);
});

test("too many refreshes from the site's address is no answer either: the session is kept", async (t) => {
  const { createServer } = await import("node:http");
  let status = 429, asked = 0;
  const auth = createServer((q, r) => { q.resume(); asked++; r.writeHead(status, { "content-type": "application/json" }); r.end(JSON.stringify({ code: "over_request_rate_limit", error_code: "over_request_rate_limit", msg: "Request rate limit reached" })); });
  await new Promise((r) => auth.listen(0, "127.0.0.1", r));
  t.after(() => auth.close());
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), old = Math.floor(Date.now() / 1000) - 60;
  const session = JSON.stringify({ access_token: `${b64({ alg: "ES256", kid: "k", typ: "JWT" })}.${b64({ sub: "x", exp: old })}.c2ln`, refresh_token: "r", expires_at: old, expires_in: 3600, token_type: "bearer", user: { id: "x" } });
  const ask = async () => { asked = 0; const kept = { at: session }, calm = calmAuth(); const c = createClient(`http://127.0.0.1:${auth.address().port}`, S.ANON_KEY, { global: { fetch: calm.fetch }, auth: { autoRefreshToken: false, persistSession: true, storageKey: "at", storage: { getItem: (k) => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: (k) => { if (!calm.limited) delete kept[k]; } } } }); return { error: (await claimsSoon(c, 8000)).error, kept }; };
  const r = await ask();
  assert.ok(isAuthRetryableFetchError(r.error), String(r.error));
  assert.ok(r.kept.at);
  assert.equal(asked, 1, "and Auth is asked once, not more often the more it says no");
  status = 400;
  assert.ok(!(await ask()).kept.at, "a session that is over is still over");
});

test("the page is told whose account answers", async () => {
  assert.deepEqual(ok(await ask(one, "GET", "/api/info"), "info").user, { id: user.id, email: user.email });
});

test("docs and sheets over two instances: a suggestion sent twice is one, and a sheet's versions are all there", async () => {
  const d = await one.create(client, user, { kind: "doc", title: "Plan" }), doc = `/api/artifacts/${d.id}/doc`, tab = `${doc}/tabs/t1`;
  const t = ok(await ask(one, "GET", tab), "tab");
  ok(await ask(one, "PUT", tab, { markdown: "One line.\n", base: t.hash }), "typed");
  const sg = { cid: "s-0123456789ab", tab: "t1", kind: "text", text: " More.", quote: "", before: "One line.", after: "" };
  const a = await ask(one, "POST", `${doc}/suggestions`, sg), b = await ask(two, "POST", `${doc}/suggestions`, sg);
  ok(a, "suggested"); ok(b, "sent again elsewhere");
  assert.equal(b.data.id, a.data.id);
  assert.equal(ok(await ask(two, "GET", `${doc}/suggestions`), "list").items.length, 1);
  ok(await ask(two, "POST", `${doc}/suggestions/${a.data.id}/accept`, {}), "accepted");
  assert.match(ok(await ask(one, "GET", tab), "tab after").markdown, /One line\. ?More\./);

  const s = await one.create(client, user, { kind: "sheet", title: "Sums" }), sheet = `/api/artifacts/${s.id}/sheet`;
  const put = (host, v) => ask(host, "POST", `${sheet}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[v]] }] });
  ok(await put(one, "mine"), "cell");
  ok(await ask(two, "POST", `${sheet}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["the agent's"]] }], as: "agent", name: "Writer" }), "an agent, elsewhere");
  const list = ok(await ask(one, "GET", `${sheet}/versions`), "versions"), old = (list.versions || list).at(-1);
  ok(await ask(two, "POST", `${sheet}/versions/${old.id}/restore`, {}), "restored elsewhere");
  const after = ok(await ask(one, "GET", `${sheet}/versions`), "versions after");
  assert.equal((after.versions || after).length, (list.versions || list).length + 1);
});
