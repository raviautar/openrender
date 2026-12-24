// A render's runtime on the server (lib/runtime*.mjs): who may ask, what was allowed and when that ends, what the
// claude command is started with, the limits, saved data and MCP servers. `claude` is always the stand-in.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, startServer, collectEvents } from "./helpers.mjs";
import { buildQuestion, bare, cleanEnv, claudeArgs } from "../lib/runtime-claude.mjs";

const FIX = path.join(ROOT, "test", "fixtures");
const CLAUDE = { name: "Claude", kind: "agent" }, OTHER = { name: "Stranger", kind: "agent" }, ME = { name: "You", kind: "person" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function until(fn, ms = 4000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("waited too long"); await wait(20); } }

// A server whose renders' code is set by the test: code(id, hash, author, extra).
async function setup(t, { env = {}, claude = true, ...options } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-"));
  fs.copyFileSync(path.join(FIX, "fake-claude.mjs"), path.join(dir, "claude.mjs"));
  fs.chmodSync(path.join(dir, "claude.mjs"), 0o755);
  const servers = path.join(dir, "servers.json");
  const notes = (extra = []) => fs.writeFileSync(servers, JSON.stringify({ mcpServers: { notes: { command: process.execPath, args: [path.join(FIX, "mcp-notes.mjs"), ...extra], env: { NOTES_KEY: "k" } } } }));
  notes();
  const codes = new Map();
  const s = await startServer({
    runtimeOptions: {
      codeOf: (id) => codes.get(id) || null,
      env: { ...process.env, ANTHROPIC_API_KEY: "sk-never", CLAUDE_CODE_OAUTH_TOKEN: "never", AWS_SECRET_ACCESS_KEY: "never", OPENRENDER_CLAUDE: claude ? path.join(dir, "claude.mjs") : path.join(dir, "nothing"), OPENRENDER_MCP_SERVERS: servers, ...env },
      ...options,
    },
  });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const origin = s.url;
  const req = (method, p, body, headers = {}) => fetch(s.url + p, { method, headers: { origin, "content-type": "application/json", ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const rt = (id, method, p, body, headers) => req(method, `/api/artifacts/${id}/runtime${p}`, body, headers);
  const make = async () => { const a = await (await req("POST", "/api/artifacts", { type: "whiteboard", title: "App" })).json(); codes.set(a.id, { hash: "h1", author: CLAUDE, authors: [CLAUDE] }); return a.id; };
  const code = (id, hash, author, extra = {}) => { codes.set(id, { hash, author, authors: [author], ...extra }); s.app.hub.emit({ type: "changed", id, path: "x" }); };
  const allow = async (id, q, hash = "h1", more = {}) => {
    const a = await (await rt(id, "POST", "/ask", { ...q, hash })).json();
    if (a.allowed) return a;
    const r = await rt(id, "POST", "/allow", { ask: a.ask, ...more });
    assert.equal(r.status, 200, await r.clone().text());
    return r.json();
  };
  const ask = async (id, prompt, extra = {}) => {
    const r = await rt(id, "POST", "/claude", { hash: "h1", prompt, ...extra });
    if (r.status !== 200) return { status: r.status, ...(await r.json()) };
    const lines = (await r.text()).trim().split("\n").map((l) => JSON.parse(l));
    const last = lines.at(-1);
    return { status: 200, code: last.error?.code, error: last.error?.message, text: last.text, data: last.data, pieces: lines.filter((l) => l.text && !l.done).map((l) => l.text) };
  };
  const log = () => { try { return fs.readFileSync(path.join(dir, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  return { ...s, req, rt, make, code, allow, ask, log, notes, dir, codes };
}
const answer = async (r) => ({ status: r.status, ...(await r.json()) });

test("Claude: nothing before the person's yes, then the answer in pieces and whole", async (t) => {
  const s = await setup(t), id = await s.make();
  assert.equal((await s.ask(id, "hi")).code, "ask_claude");
  assert.equal(s.log().length, 0);
  const q = await answer(await s.rt(id, "POST", "/ask", { what: "claude", hash: "h1" }));
  assert.equal(q.allowed, false);
  assert.deepEqual(q.author, CLAUDE);
  assert.equal((await s.ask(id, "hi")).code, "ask_claude", "asking allows nothing");
  await s.allow(id, { what: "claude" });
  const r = await s.ask(id, "hi");
  assert.deepEqual([r.text, r.pieces], ["Hello", ["Hel", "lo"]]);
  assert.deepEqual((await s.ask(id, "hi", { schema: { type: "object", properties: { name: { type: "string" } } } })).data, { name: "Ada" });
});

test("Claude: started bare, in an empty folder that goes away, with the question on stdin only and no keys", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id, { what: "claude" });
  const evil = '$(touch /tmp/owned) `id` "; rm -rf ~ # --dangerously-skip-permissions @/etc/passwd\n/login';
  await s.ask(id, evil, { system: "--tools Bash", model: "--mcp-config=/etc/passwd" });
  const [l] = s.log();
  assert.equal(JSON.stringify(l.argv).includes("touch"), false);
  assert.equal(l.argv.filter((a) => a.includes("dangerously") || a.includes("passwd") || a === "--tools Bash").length, 0);
  assert.equal(l.argv[l.argv.indexOf("--tools") + 1], "");
  assert.equal(l.argv[l.argv.indexOf("--setting-sources") + 1], "");
  assert.equal(l.argv[l.argv.indexOf("--model") + 1], "sonnet");
  for (const f of ["--safe-mode", "--restricted", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--no-chrome"]) assert.ok(l.argv.includes(f), f);
  assert.ok(l.stdin.includes("touch /tmp/owned"));
  assert.equal(l.stdin.trim().split("\n").length, 1);
  assert.deepEqual(l.files, []);
  assert.ok(!l.cwd.startsWith(fs.realpathSync(s.base)));
  await until(() => !fs.existsSync(l.cwd));
  for (const k of ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "AWS_SECRET_ACCESS_KEY", "OPENRENDER_DATA", "CLAUDECODE"]) assert.equal(l.env[k], undefined, k);
});

test("Claude: a run that reports a tool, a server, a skill, an outside plugin or nothing at all is stopped", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id, { what: "claude" });
  for (const w of ["LOADS_TOOL", "LOADS_SERVER", "LOADS_SKILL", "LOADS_PLUGIN", "NO_REPORT"]) {
    const r = await s.ask(id, w);
    assert.equal(r.code, "not_bare", w);
    assert.deepEqual(r.pieces, [], w);
  }
  assert.equal(bare({ tools: ["StructuredOutput"], mcp_servers: [] }, false), false);
  assert.equal(bare({ tools: ["StructuredOutput"], mcp_servers: [] }, true), true);
  assert.equal(bare({ tools: [] }, false), false, "no word on servers is not a yes");
});

test("Claude: plain errors, none with a path in it", async (t) => {
  const s = await setup(t, { limits: { perMinute: 50 } }), id = await s.make();
  await s.allow(id, { what: "claude" });
  for (const [w, code, says] of [["SIGNED_OUT", "signed_out", /signed out/], ["USED_UP", "usage", /usage limit/], ["BUSY", "overloaded", /busy/], ["CRASH", "failed", /couldn't answer/], ["FLOOD", "too_long", /too long/]]) {
    const r = await s.ask(id, w);
    assert.equal(r.code, code, w);
    assert.match(r.error, says);
    assert.doesNotMatch(r.error, /\//);
  }
  const none = await setup(t, { claude: false }), nid = await none.make();
  await none.allow(nid, { what: "claude" });
  assert.equal((await none.ask(nid, "hi")).code, "missing");
});

test("Claude: a timeout, and a page that goes away, stop the process", async (t) => {
  const s = await setup(t, { claudeMs: 5000 }), id = await s.make();
  await s.allow(id, { what: "claude" });
  assert.equal((await s.ask(id, "HANG")).code, "timeout");
  await until(() => !alive(s.log()[0].pid));
  const c = new AbortController();
  const p = fetch(`${s.url}/api/artifacts/${id}/runtime/claude`, { method: "POST", signal: c.signal, headers: { origin: s.url, "content-type": "application/json" }, body: JSON.stringify({ hash: "h1", prompt: "HANG 2" }) }).then((r) => r.text()).catch(() => "gone");
  await until(() => s.log().length === 2);
  c.abort();
  assert.equal(await p, "gone");
  await until(() => !alive(s.log()[1].pid), 4000);      // sooner than the timeout
});

test("Claude: so many a minute, so many at once, the rest wait their turn", async (t) => {
  const s = await setup(t, { limits: { perMinute: 5, atOnce: 1, waiting: 2 } }), id = await s.make();
  await s.allow(id, { what: "claude" });
  const all = await Promise.all([1, 2, 3, 4].map((n) => s.ask(id, `SLOW ${n}`)));
  assert.equal(all.filter((r) => r.text === "Hello").length, 3);
  assert.equal(all.filter((r) => r.code === "busy").length, 1);
  assert.equal((await s.ask(id, "five")).text, "Hello");
  assert.equal((await s.ask(id, "six")).code, "rate");
  const other = await s.make();
  await s.allow(other, { what: "claude" });
  assert.equal((await s.ask(other, "mine")).text, "Hello", "one render's limit isn't another's");
});

test("a question: what gets through to Claude and what doesn't", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2]).toString("base64"), pdf = Buffer.from("%PDF-1.7").toString("base64");
  const img = (media_type, data) => ({ type: "image", source: { type: "base64", media_type, data } });
  const q = (content, more) => buildQuestion({ messages: [{ role: "user", content }], ...more });
  assert.deepEqual(q([{ type: "text", text: "a", cache_control: {}, extra: 1 }]).content, [{ type: "text", text: "Text:\na" }]);
  assert.equal(q([img("image/png", png), { type: "document", source: { type: "base64", media_type: "application/pdf", data: pdf } }]).content.length, 2);
  for (const c of [[img("image/jpeg", png)], [img("image/svg+xml", png)], [{ type: "image", source: { type: "url", url: "http://127.0.0.1/" } }], [{ type: "tool_result", content: "x" }], [{ type: "document", source: { type: "file", file_id: "f" } }], "", [], 5]) assert.throws(() => q(c), undefined, JSON.stringify(c));
  assert.throws(() => q("x".repeat(200_001)), /too long/);
  assert.throws(() => buildQuestion({ messages: [{ role: "system", content: "x" }] }));
  assert.throws(() => buildQuestion({ messages: [{ role: "assistant", content: "x" }] }));
  assert.throws(() => q("a", { schema: { type: "array" } }));
  assert.throws(() => q("a", { schema: { type: "object", d: "x".repeat(17_000) } }), /too long/);
  assert.match(JSON.stringify(buildQuestion({ messages: [{ role: "user", content: "one" }, { role: "assistant", content: "two" }, { role: "user", content: "three" }] }).content), /user said.*one.*assistant said.*two.*user said.*three/);
  assert.equal(buildQuestion({ prompt: "x", model: "claude-opus-5-5" }).model, "sonnet");
  assert.equal(buildQuestion({ prompt: "x", model: "claude-3-haiku" }).model, "haiku");
  assert.deepEqual(Object.keys(cleanEnv({ HOME: "/h", ANTHROPIC_API_KEY: "k", FOO: "1" })), ["HOME"]);
  assert.ok(!claudeArgs({ model: "haiku", schema: null }).includes("--json-schema"));
});

test("who may ask: only this server's own page, at this computer's own address", async (t) => {
  const s = await setup(t, { env: { OPENRENDER_PUBLIC_URL: "https://render.example" } }), id = await s.make();
  const tries = [["POST", "/ask", { what: "claude", hash: "h1" }], ["POST", "/allow", { ask: "x" }], ["DELETE", "/allow", {}], ["POST", "/claude", { hash: "h1", prompt: "x" }], ["POST", "/tools", { hash: "h1", server: "notes" }], ["POST", "/call", { hash: "h1", server: "notes", tool: "env" }], ["GET", "/servers?hash=h1"]];
  for (const [m, p, b] of tries) {
    for (const origin of ["null", "http://evil.example", "http://127.0.0.1:1", ""]) {
      const r = await s.rt(id, m, p, b, { origin });
      assert.equal(r.status, 403, `${m} ${p} from ${origin}`);
      assert.equal(r.headers.get("access-control-allow-origin"), null);
    }
    const bareReq = await fetch(`${s.url}/api/artifacts/${id}/runtime${p}`, { method: m, ...(b ? { body: JSON.stringify(b) } : {}) });
    assert.equal(bareReq.status, 403, `${m} ${p} with no Origin (an agent, a script)`);
    assert.equal((await s.rt(id, m, p, b, { "x-forwarded-for": "9.9.9.9" })).status, 403, `${m} ${p} through a proxy`);
  }
  for (const h of [{ origin: "null" }, { origin: "http://evil.example" }]) {
    assert.equal((await s.rt(id, "GET", "/storage", undefined, h)).status, 403);
    assert.equal((await s.rt(id, "PUT", "/storage", { key: "a", value: "b" }, h)).status, 403);
    assert.equal((await s.rt(id, "DELETE", "/storage?scope=all", undefined, h)).status, 403);
    assert.equal((await s.rt(id, "GET", "", undefined, h)).status, 403);
  }
  assert.equal((await s.rt(id, "OPTIONS", "/claude")).headers.get("access-control-allow-origin"), null);
  // The page's own GET of its connectors carries no Origin; the browser's sec-fetch-site says it is the same page.
  const own = await fetch(`${s.url}/api/artifacts/${id}/runtime/servers?hash=h1`, { headers: { "sec-fetch-site": "same-origin" } });
  assert.notEqual(own.status, 403, await own.text());
  for (const site of ["cross-site", "same-site"]) assert.equal((await fetch(`${s.url}/api/artifacts/${id}/runtime/servers?hash=h1`, { headers: { "sec-fetch-site": site } })).status, 403, site);
});

test("a yes is for one question: one use, one render, one code, not for ever", async (t) => {
  let time = Date.now();
  const s = await setup(t, { now: () => time }), id = await s.make(), other = await s.make();
  const asked = async (x = id, hash = "h1") => (await (await s.rt(x, "POST", "/ask", { what: "claude", hash })).json()).ask;
  assert.equal((await s.rt(id, "POST", "/allow", { ask: "made-up" })).status, 410);
  assert.equal((await s.rt(other, "POST", "/allow", { ask: await asked() })).status, 410, "another render's question");
  let k = await asked();
  time += 6 * 60_000;
  assert.equal((await s.rt(id, "POST", "/allow", { ask: k })).status, 410, "too late");
  k = await asked();
  s.code(id, "h2", CLAUDE);
  assert.equal((await s.rt(id, "POST", "/allow", { ask: k })).status, 409, "the code changed under the question");
  assert.equal((await s.rt(id, "POST", "/ask", { what: "claude", hash: "h1" })).status, 409);
  k = await asked(id, "h2");
  assert.equal((await s.rt(id, "POST", "/allow", { ask: k })).status, 200);
  assert.equal((await s.rt(id, "POST", "/allow", { ask: k })).status, 410, "used");
});

test("permissions end when somebody else changes the code", async (t) => {
  const s = await setup(t);
  const allowed = async (id) => (await (await s.rt(id, "GET", "")).json()).claude;
  const fresh = async () => { const id = await s.make(); await s.allow(id, { what: "claude" }); assert.equal(await allowed(id), true); return id; };
  let id = await fresh();
  s.code(id, "h2", CLAUDE); assert.equal(await allowed(id), true, "the same author");
  s.code(id, "h3", ME); assert.equal(await allowed(id), true, "the person");
  assert.equal((await s.ask(id, "x", { hash: "h2" })).code, "changed", "a page still on older code");
  s.code(id, "h4", OTHER); assert.equal(await allowed(id), false, "another agent");
  id = await fresh();
  s.code(id, "h2", OTHER); s.code(id, "h3", CLAUDE);
  assert.equal(await allowed(id), false, "another agent in between");
  id = await fresh();
  s.code(id, "h2", { name: "Edited on disk", kind: "file" }); assert.equal(await allowed(id), false, "a file on disk");
  id = await fresh();
  s.code(id, "h0", ME, { restored: true }); assert.equal(await allowed(id), false, "an older version brought back");
  id = await fresh();
  s.code(id, "h2", CLAUDE, { authors: [OTHER, CLAUDE] }); assert.equal(await allowed(id), false, "one version two wrote");
  id = await fresh();
  s.codes.set(id, { hash: "h9", author: OTHER, authors: [OTHER] });
  assert.equal((await s.ask(id, "x", { hash: "h9" })).code, "ask_claude", "found at the question when no event came");
});

test("taking a permission back stops what is running; a copy, the trash and a file write carry none", async (t) => {
  const s = await setup(t), id = await s.make();
  await s.allow(id, { what: "claude" });
  const p = s.ask(id, "HANG");
  await until(() => s.log().length === 1);
  assert.equal((await s.rt(id, "DELETE", "/allow", {})).status, 200);
  assert.equal((await p).code, "cancelled");
  await until(() => !alive(s.log()[0].pid));
  assert.equal((await s.ask(id, "x")).code, "ask_claude");
  await s.allow(id, { what: "claude" });
  const copy = await (await s.req("POST", `/api/artifacts/${id}/duplicate`)).json();
  s.codes.set(copy.id, s.codes.get(id));
  assert.equal((await s.ask(copy.id, "x")).code, "ask_claude");
  assert.ok(!fs.existsSync(path.join(s.dataDir, "artifacts", id, ".runtime", "permissions.json")));
  const { trashId } = await (await s.req("DELETE", `/api/artifacts/${id}`)).json();
  assert.deepEqual(fs.readdirSync(path.join(s.dataDir, "runtime", "allowed")), []);
  await s.req("POST", `/api/trash/${trashId}/restore`);
  assert.equal((await s.ask(id, "x")).code, "ask_claude");
});

test("storage: personal and shared, sizes, missing keys, no way out of its folder", async (t) => {
  const s = await setup(t), id = await s.make(), other = await s.make();
  const put = (key, value, scope, x = id) => s.rt(x, "PUT", "/storage", { key, value, scope });
  const get = async (key, scope = "personal", x = id) => answer(await s.rt(x, "GET", `/storage?scope=${scope}&key=${encodeURIComponent(key)}`));
  assert.equal((await put("todo:1", "é")).status, 200);
  await put("todo:1", "everyone", "shared");
  assert.deepEqual([(await get("todo:1")).value, (await get("todo:1", "shared")).value], ["é", "everyone"]);
  assert.equal((await get("todo:1", "personal", other)).code, "no_key");
  await put("x", "1");
  assert.deepEqual((await answer(await s.rt(id, "GET", "/storage?prefix=todo"))).keys, ["todo:1"]);
  for (const k of ["", "a b", "a/b", "..\\x", "a'b", 'a"b', "x".repeat(201), "a\u0000"]) assert.equal((await put(k, "v")).status, 400, JSON.stringify(k));
  for (const k of ["..", ".", "__proto__", "constructor", "%2e%2e", "ü"]) { assert.equal((await put(k, `v${k}`)).status, 200, k); assert.equal((await get(k)).value, `v${k}`); }
  for (const v of [1, null, { a: 1 }, undefined]) assert.equal((await put("n", v)).status, 400);
  assert.equal((await put("big", "x".repeat((5 << 20) + 1))).status, 413);
  for (const sc of ["../../x", "constructor", "me"]) assert.equal((await put("a", "b", sc)).status, 400, sc);
  const root = path.join(s.dataDir, "artifacts", id, ".runtime", "storage");
  assert.deepEqual(fs.readdirSync(root).sort(), ["personal", "shared"]);
  assert.ok(fs.readdirSync(path.join(root, "personal", "me")).every((f) => /^[0-9a-f]{40}\.json$/.test(f)));
  for (const p of [".runtime/storage/shared", `.runtime/storage/personal/me/${fs.readdirSync(path.join(root, "personal", "me"))[0]}`]) {
    assert.notEqual((await fetch(`${s.url}/a/${id}/files/${p}`)).status, 200);
    assert.notEqual((await fetch(`${s.url}/api/artifacts/${id}/files/${p}`)).status, 200);
  }
  assert.ok((await answer(await s.req("GET", `/api/artifacts/${id}/storage`))).parts.some((p) => p.label === "Saved data" && p.bytes > 0));
});

test("storage: a copy takes the shared part only; clearing; 100 MB for both scopes; the pages hear of it", async (t) => {
  const s = await setup(t, { limits: { writesPerMinute: 10_000 } }), id = await s.make();
  const put = (key, value, scope = "personal") => s.rt(id, "PUT", "/storage", { key, value, scope });
  await put("mine", "secret"); await put("ours", "open", "shared");
  const copy = (await (await s.req("POST", `/api/artifacts/${id}/duplicate`)).json()).id;
  const sum = async (x) => { const o = (await (await s.rt(x, "GET", "")).json()).storage; return [o.personal.keys, o.shared.keys]; };
  assert.deepEqual(await sum(copy), [0, 1]);
  assert.equal(fs.existsSync(path.join(s.dataDir, "artifacts", copy, ".runtime", "storage", "personal")), false);
  const five = "x".repeat((5 << 20) - 10);
  let st = 200, n = 0;
  while (st === 200 && n < 30) { st = (await put(`f${n}`, five, n % 2 ? "shared" : "personal")).status; n++; }
  assert.equal(st, 413);
  assert.equal(n, 20);
  assert.equal((await put("mine", "still fits")).status, 200);
  const ev = await collectEvents(s.url, (l) => l.some((e) => e.type === "runtime" && e.change === "storage"));
  assert.equal((await answer(await s.rt(id, "DELETE", "/storage?scope=personal"))).cleared > 1, true);
  assert.equal((await ev.events).at(-1).id, id);
  assert.equal((await sum(id))[0], 0);
  assert.ok((await sum(id))[1] > 0);
  await s.rt(id, "DELETE", "/storage?scope=all");
  assert.deepEqual(await sum(id), [0, 0]);
});

test("storage at the public address: each visitor's own, and no clearing", async (t) => {
  const s = await setup(t, { env: { OPENRENDER_PUBLIC_URL: "https://render.example" } }), id = await s.make();
  await s.rt(id, "PUT", "/storage", { key: "k", value: "the person's" });
  const via = (v) => ({ "x-forwarded-for": "9.9.9.9", ...(v ? { "x-openrender-visitor": v } : {}) });
  assert.equal((await s.rt(id, "GET", "/storage?key=k", undefined, via("aaaaaaaaaaaa"))).status, 404);
  assert.equal((await s.rt(id, "PUT", "/storage", { key: "k", value: "a's" }, via("aaaaaaaaaaaa"))).status, 200);
  assert.equal((await answer(await s.rt(id, "GET", "/storage?key=k", undefined, via("aaaaaaaaaaaa")))).value, "a's");
  assert.equal((await answer(await s.rt(id, "GET", "/storage?key=k"))).value, "the person's");
  for (const v of [null, "me", "../../shared", "a"]) assert.equal((await s.rt(id, "GET", "/storage?key=k", undefined, via(v))).status, 403, String(v));
  assert.equal((await s.rt(id, "DELETE", "/storage?scope=all", undefined, via("aaaaaaaaaaaa"))).status, 403);
});

test("MCP: a server, then each tool, only after a yes; once or always", async (t) => {
  const s = await setup(t), id = await s.make();
  const call = async (tool, args = {}, more = {}) => answer(await s.rt(id, "POST", "/call", { hash: "h1", server: "notes", tool, args, ...more }));
  assert.deepEqual((await answer(await s.rt(id, "GET", "/servers?hash=h1"))).servers, [{ name: "notes", allowed: false }]);
  assert.equal((await answer(await s.rt(id, "POST", "/tools", { hash: "h1", server: "notes" }))).code, "ask_server");
  assert.equal((await call("list_notes")).code, "ask_server");
  assert.equal((await answer(await s.rt(id, "POST", "/ask", { what: "tool", server: "notes", tool: "list_notes", hash: "h1" }))).code, "ask_server");
  assert.equal(s.app.runtime.mcp.running, 0, "nothing started before the yes");
  await s.allow(id, { what: "server", server: "notes" });
  const { tools } = await answer(await s.rt(id, "POST", "/tools", { hash: "h1", server: "notes" }));
  assert.deepEqual(tools.slice(0, 2).map((x) => [x.name, x.readOnly, x.allowed]), [["list_notes", true, false], ["add_note", false, false]]);
  assert.equal((await call("add_note", { text: "a" })).code, "ask_tool");
  const once = await s.allow(id, { what: "tool", server: "notes", tool: "add_note", args: { text: "a" } }, "h1", { once: true });
  assert.equal((await call("add_note", { text: "b" }, { pass: once.pass })).code, "ask_tool", "a yes for other words");
  const again = await s.allow(id, { what: "tool", server: "notes", tool: "add_note", args: { text: "a" } }, "h1", { once: true });
  assert.match((await call("add_note", { text: "a" }, { pass: again.pass })).content[0].text, /2 notes/);
  assert.equal((await call("add_note", { text: "a" }, { pass: again.pass })).code, "ask_tool", "a pass is used once");
  await s.allow(id, { what: "tool", server: "notes", tool: "add_note" });
  assert.match((await call("add_note", { text: "c" })).content[0].text, /3 notes/);
  assert.equal((await call("list_notes")).code, "ask_tool", "another tool asks for itself");
  assert.equal((await call("nope")).code, "no_tool");
  assert.equal((await answer(await s.rt(id, "POST", "/tools", { hash: "h1", server: "constructor" }))).code, "no_server");
});

test("MCP: a tool that describes itself otherwise, or another command under the same name, asks again", async (t) => {
  const s = await setup(t), id = await s.make();
  const call = async (tool, args = {}) => answer(await s.rt(id, "POST", "/call", { hash: "h1", server: "notes", tool, args }));
  await s.allow(id, { what: "server", server: "notes" });
  for (const x of ["add_note", "change", "env", "pid", "hang"]) await s.allow(id, { what: "tool", server: "notes", tool: x });
  const names = (await call("env")).content[0].text.split(",");
  assert.ok(names.includes("NOTES_KEY"));
  for (const k of ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "AWS_SECRET_ACCESS_KEY"]) assert.ok(!names.includes(k), k);
  const pid = Number((await call("pid")).content[0].text);
  const other = await s.make();
  await s.allow(other, { what: "server", server: "notes" });
  await s.allow(other, { what: "tool", server: "notes", tool: "pid" });
  assert.notEqual(Number((await answer(await s.rt(other, "POST", "/call", { hash: "h1", server: "notes", tool: "pid" }))).content[0].text), pid, "each render has its own");
  await call("change");
  assert.equal((await call("add_note", { text: "x" })).code, "ask_tool");
  s.notes(["--other"]);
  assert.equal((await call("pid")).code, "ask_server");
  s.notes();
  const hung = call("hang");
  await wait(200);
  s.code(id, "h2", OTHER);
  assert.notEqual((await hung).status, 200);
  await until(() => !alive(pid));
});

test("a dashboard's own code: its hash and who wrote it", async (t) => {
  const s = await startServer({ runtimeOptions: { env: { ...process.env, OPENRENDER_CLAUDE: path.join(FIX, "nothing") } } });
  t.after(() => s.stop());
  const req = async (m, p, b) => answer(await fetch(s.url + p, { method: m, headers: { origin: s.url, "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) }));
  const { id } = await req("POST", "/api/artifacts", { type: "data", title: "D" });
  const write = (text, as, name) => req("POST", `/api/artifacts/${id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text } }], as, name });
  const allow = async () => { const { code } = await req("GET", `/api/artifacts/${id}/dash`); const a = await req("POST", `/api/artifacts/${id}/runtime/ask`, { what: "claude", hash: code }); return req("POST", `/api/artifacts/${id}/runtime/allow`, { ask: a.ask }); };
  const ok = async () => (await req("GET", `/api/artifacts/${id}/runtime`)).claude;
  await write("<p>one</p>", "agent", "Claude");
  assert.equal((await allow()).allowed, true);
  await write("<p>two</p>", "agent", "Claude");
  assert.equal(await ok(), true);
  await req("POST", `/api/artifacts/${id}/dash/write`, { writes: [{ op: "set", path: "dash/params", data: { a: 1 } }], as: "agent", name: "Claude" });
  assert.equal(await ok(), true);
  await write("<p>three</p>", "agent", "Stranger");
  assert.equal(await ok(), false);
  const wb = await req("POST", "/api/artifacts", { type: "whiteboard" });
  assert.equal((await req("POST", `/api/artifacts/${wb.id}/runtime/ask`, { what: "claude", hash: "x" })).code, "not_here");
});
