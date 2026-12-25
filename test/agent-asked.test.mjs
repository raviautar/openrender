// The moment the person asks an agent something, the pages it worked on in the last half hour show it at work, before its
// first call: Claude Code's hooks (hooks/hooks.json, bin/at-work.mjs) say asked and done, and the MCP server's calls carry
// the same session as a hash (x-openrender-asker). Another session's, or one too old, shows nothing. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { startServer } from "./helpers.mjs";
import { createLive } from "../viewer/agent-live.js";
import { askerOf, markSession, marked, localServer, AT_WORK_OFF } from "../lib/asker.mjs";

let S;
const heard = [], stop = new AbortController();
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const r = (await fetch(S.url + "/api/events", { signal: stop.signal })).body.getReader();
  (async () => {
    let buf = "";
    try { for (;;) { const { value, done } = await r.read(); if (done) return; buf += Buffer.from(value).toString("utf8"); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const d = /^data: (.*)$/m.exec(buf.slice(0, i)); buf = buf.slice(i + 2); if (d) try { heard.push(JSON.parse(d[1])); } catch {} } } } catch {}
  })();
});
after(async () => { stop.abort(); await S.stop(); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Where the MCP server leaves its marks, for these tests only.
const MARKS = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-marks-"));
after(() => fs.rmSync(MARKS, { recursive: true, force: true }));
const ENV = { ...process.env, OPENRENDER_AT_WORK_DIR: MARKS };
delete ENV.OPENRENDER_AT_WORK;
// the hook as Claude Code runs it: the hook's JSON on stdin
const AT_WORK = new URL("../bin/at-work.mjs", import.meta.url).pathname;
const hook = (state, session, { env = {}, input } = {}) => new Promise((res) => {
  const t0 = Date.now();
  const p = spawn(process.execPath, [AT_WORK, state], { env: { ...ENV, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = ""; p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
  p.on("close", (code) => res({ code, out, err, ms: Date.now() - t0 }));
  p.stdin.on("error", () => {});
  p.stdin.end(input ?? JSON.stringify({ session_id: session, hook_event_name: state === "done" ? "Stop" : "UserPromptSubmit", prompt: "add vat" }));
});
// A server on this computer that only notes what it is sent, and answers late if told to.
async function listener(late = 0) {
  const got = [];
  const server = http.createServer((req, res) => {
    let body = ""; req.on("data", (d) => { body += d; });
    req.on("end", () => { got.push({ path: req.url, body, at: Date.now() }); setTimeout(() => res.end("{}"), late); });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { got, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
const until = async (ok, ms = 3000) => { const t = Date.now(); while (!ok() && Date.now() - t < ms) await wait(25); return ok(); };

test("asked: the sheet the session worked on shows it at work at once; done ends it; another session shows nothing", async () => {
  const a = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Café year" }) })).json();
  const b = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Other" }) })).json();
  const asker = askerOf("2f6c1a9e-0000-4000-8000-00000000c0fe");
  await fetch(`${S.url}/api/artifacts/${a.id}/sheet`, { headers: { "x-openrender-session": "s-mcp-1", "x-openrender-agent": "Claude", "x-openrender-asker": asker } });
  await fetch(`${S.url}/api/artifacts/${b.id}/sheet`, { headers: { "x-openrender-session": "s-mcp-2", "x-openrender-agent": "Claude", "x-openrender-asker": askerOf("another-session") } });
  assert.ok(markSession(asker, S.url, ENV), "the MCP server's mark for its session");
  markSession(askerOf("another-session"), S.url, ENV);
  await wait(200);
  heard.length = 0;
  const t0 = Date.now(), h = await hook("asked", "2f6c1a9e-0000-4000-8000-00000000c0fe");
  assert.equal(h.code, 0); assert.equal(h.out, "", "the hook says nothing to Claude"); assert.equal(h.err, "");
  assert.ok(await until(() => heard.some((e) => e.type === "agent" && e.state === "asked")));
  await wait(150);
  const asked = heard.filter((e) => e.type === "agent" && e.state === "asked");
  assert.deepEqual(asked.map((e) => [e.id, e.agent.name]), [[a.id, "Claude"]], "only the sheet this session worked on");
  assert.ok(Date.now() - t0 < 2000, "within 2 s of his message");
  heard.length = 0;
  await hook("done", "2f6c1a9e-0000-4000-8000-00000000c0fe");
  assert.ok(await until(() => heard.some((e) => e.type === "agent" && e.state === "done" && e.id === a.id)), "done: the sign goes");
  assert.equal((await fetch(`${S.url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker: "nope", state: "asked" }) })).status, 400);
});

test("the hook does nothing at all until this very session has used OpenRender, and the mark goes after a day", async () => {
  const L = await listener();
  try {
    // a session that never used OpenRender: no mark, nothing sent, and it is gone at once
    const h = await hook("asked", "a-session-that-never-used-it", { env: { OPENRENDER_URL: L.url } });
    assert.equal(h.code, 0); assert.equal(h.out + h.err, "");
    // another session's mark doesn't count
    markSession(askerOf("someone-else"), L.url, ENV);
    await hook("asked", "a-session-that-never-used-it", { env: { OPENRENDER_URL: L.url } });
    // a mark older than a day doesn't either, and the next mark sweeps it
    const old = askerOf("used-it-the-day-before");
    assert.ok(markSession(old, L.url, ENV));
    const dayAgo = new Date(Date.now() - 24 * 3600e3 - 1000);
    fs.utimesSync(path.join(MARKS, old), dayAgo, dayAgo);
    assert.equal(marked(old, ENV), null);
    await hook("asked", "used-it-the-day-before");
    await wait(400);
    assert.deepEqual(L.got, [], "nothing sent without this session's own mark");
    markSession(askerOf("a-later-session"), L.url, ENV);
    assert.ok(!fs.existsSync(path.join(MARKS, old)), "swept");
    // the mark holds the server's address and nothing else
    assert.equal(fs.readFileSync(path.join(MARKS, askerOf("a-later-session")), "utf8"), L.url);
  } finally { await L.close(); }
});

test("only to a server on this computer, never a hosted one, whatever OPENRENDER_URL says", async () => {
  for (const u of ["http://127.0.0.1:4321", "http://localhost:9000/x", "http://[::1]:4321"]) assert.ok(localServer(u), u);
  for (const u of ["https://openrender.example.com", "http://192.168.1.20:4321", "http://127.0.0.1.example.com", "http://user:pw@127.0.0.1:4321", "file:///etc/hosts", "nonsense"]) assert.equal(localServer(u), null, u);
  const asker = askerOf("a-hosted-session");
  assert.equal(markSession(asker, "https://openrender.example.com", ENV), false, "a hosted server: no mark at all");
  assert.ok(!fs.existsSync(path.join(MARKS, asker)));
  // a mark that names a server elsewhere (written by hand): still nothing
  fs.writeFileSync(path.join(MARKS, asker), "https://openrender.example.com");
  assert.equal(marked(asker, ENV), null);
  // OPENRENDER_URL pointing elsewhere: the hook sends to the server the session used on this computer, nowhere else
  const L = await listener();
  try {
    markSession(askerOf("local-session"), L.url, ENV);
    await hook("asked", "local-session", { env: { OPENRENDER_URL: "https://openrender.example.com", PORT: "1" } });
    assert.ok(await until(() => L.got.length === 1));
    assert.equal(L.got[0].path, "/api/agent/at-work");
  } finally { await L.close(); }
});

test("OPENRENDER_AT_WORK=off turns it off", async () => {
  const L = await listener();
  try {
    const asker = askerOf("a-session-turned-off");
    assert.equal(markSession(asker, L.url, { ...ENV, OPENRENDER_AT_WORK: "off" }), false);
    markSession(asker, L.url, ENV);
    const h = await hook("asked", "a-session-turned-off", { env: { OPENRENDER_AT_WORK: "off" } });
    assert.equal(h.code, 0);
    await wait(400);
    assert.deepEqual(L.got, []);
  } finally { await L.close(); }
});

test("the prompt: only the session's id is read; nothing of what he typed is kept, logged or sent", async () => {
  const L = await listener();
  try {
    const asker = askerOf("2a7d-real-session");
    markSession(asker, L.url, ENV);
    markSession(askerOf("hijacked"), L.url, ENV);
    const SECRET = "plum-otter-4471";
    // the prompt first, holding words that look like an id of its own; then the real one
    const input = `{"prompt":"${SECRET} \\\"session_id\\\": \\\"hijacked\\\" ${"x".repeat(200000)}","session_id":"2a7d-real-session","hook_event_name":"UserPromptSubmit","cwd":"/made/up"}`;
    assert.equal(JSON.parse(input).session_id, "2a7d-real-session");
    assert.ok(JSON.parse(input).prompt.includes('"session_id": "hijacked"'));
    const h = await hook("asked", null, { input });
    assert.equal(h.code, 0);
    assert.equal(h.out + h.err, "", "nothing said, nothing logged");
    assert.ok(await until(() => L.got.length === 1));
    await wait(300);
    assert.equal(L.got.length, 1);
    assert.deepEqual(JSON.parse(L.got[0].body), { asker, state: "asked" }, "the real session, as a hash, and nothing else");
    assert.ok(!L.got[0].body.includes(SECRET));
    for (const f of fs.readdirSync(MARKS)) assert.ok(!fs.readFileSync(path.join(MARKS, f), "utf8").includes(SECRET));
    // the script itself: no parse of the input, no console, no file written
    const src = fs.readFileSync(AT_WORK, "utf8");
    assert.doesNotMatch(src, /JSON\.parse|console\.|writeFile|appendFile|createWriteStream/);
  } finally { await L.close(); }
});

test("Claude never waits: the hook is gone at once, the message goes from a process of its own", async () => {
  const L = await listener(1500);
  try {
    markSession(askerOf("a-busy-server"), L.url, ENV);
    const h = await hook("asked", "a-busy-server");
    assert.equal(h.code, 0);
    assert.ok(await until(() => L.got.length === 1), "it was sent");
    assert.ok(h.ms < 1000, `the hook took ${h.ms} ms with a server that answers after 1.5 s`);
    // no server there at all: the same
    markSession(askerOf("no-server"), "http://127.0.0.1:9", ENV);
    const g = await hook("asked", "no-server");
    assert.equal(g.code, 0); assert.ok(g.ms < 1000);
  } finally { await L.close(); }
  const h = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8")).hooks;
  assert.equal(h.UserPromptSubmit[0].hooks[0].async, true, "asked runs in the background");
  // done is waited for, the few milliseconds the hook takes: an async Stop hook goes with claude -p's process, and the page
  // said at work for ten minutes after it stopped
  assert.notEqual(h.Stop[0].hooks[0].async, true, "done is waited for");
  const d = await hook("done", "no-server");
  assert.equal(d.code, 0); assert.ok(d.ms < 1000);
});

test("the MCP server marks its session the moment it uses an OpenRender on this computer", async () => {
  const id = "9c1e-a-session-using-openrender";
  const mcp = spawn(process.execPath, [new URL("../mcp/server.mjs", import.meta.url).pathname], { env: { ...ENV, OPENRENDER_URL: S.url, CLAUDE_CODE_SESSION_ID: id }, stdio: ["pipe", "pipe", "ignore"] });
  let out = ""; mcp.stdout.on("data", (d) => { out += d; });
  try {
    const send = (m) => mcp.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
    assert.ok(await until(() => out.includes('"id":1')));
    assert.equal(marked(askerOf(id), ENV), null, "not before it is used");
    send({ id: 2, method: "tools/call", params: { name: "list_artifacts", arguments: {} } });
    assert.ok(await until(() => out.includes('"id":2'), 8000));
    assert.equal(marked(askerOf(id), ENV), S.url);
  } finally { mcp.kill(); }
});

test("the page: asked says working at once, until it reads, writes or is done", () => {
  let t = 1e12;
  const L = createLive({ now: () => t });
  const claude = { name: "Claude", kind: "agent" };
  L.event({ type: "agent", state: "asked", agent: claude });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: false }, "Claude is working");
  t += 5000;
  L.event({ type: "agent", state: "reading", agent: claude });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: true }, "then reading");
  // it writes; once the write has been said, it is still at work until it is done
  L.event({ type: "agent", state: "did", agent: claude });
  L.event({ type: "agent", state: "wrote", agent: claude, change: { id: "c1", agent: claude, at: new Date(t).toISOString(), places: [] }, places: [] });
  assert.ok(L.view().writing);
  t += 60000;
  assert.equal(L.view().writing, null);
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: false }, "a minute on, still working: it isn't done");
  assert.equal(L.view().card, null, "its card waits till it's done: no card coming up between two writes");
  L.event({ type: "agent", state: "done", agent: claude });
  t += 2000;
  assert.equal(L.view().reading, null, "done: gone");
  assert.equal(L.view().card?.id, "c1", "done: now its card");
  // asked and never done (its Stop hook didn't run, or he stopped it by hand): gone once it has said nothing for two
  // minutes, and after ten minutes however much it says
  L.event({ type: "agent", state: "asked", agent: claude });
  t += 110000;
  assert.ok(L.view().reading, "quiet a little under two minutes: still working");
  t += 15000;
  assert.equal(L.view().reading, null, "quiet two minutes: gone");
  L.event({ type: "agent", state: "asked", agent: claude });
  for (let i = 0; i < 9; i++) { t += 60000; L.event({ type: "agent", state: "reading", agent: claude }); }
  t += 5000;
  assert.ok(L.view().reading, "heard every minute: at work for nine");
  t += 60000;
  assert.equal(L.view().reading, null, "ten minutes: gone");
});

test("Claude Code runs the hooks: UserPromptSubmit says asked, Stop says done", () => {
  const h = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8")).hooks;
  assert.match(h.UserPromptSubmit[0].hooks[0].command, /bin\/at-work\.mjs" asked 2>\/dev\/null \|\| true$/);
  assert.match(h.Stop[0].hooks[0].command, /bin\/at-work\.mjs" done 2>\/dev\/null \|\| true$/);
  assert.match(fs.readFileSync(new URL("../mcp/server.mjs", import.meta.url), "utf8"), /"x-openrender-asker": ASKER/);
  // said where he'd look: what the hooks send, only to his computer, and the switch that turns them off
  for (const f of ["../README.md", "../site/lib/pages.ts"]) {
    const t = fs.readFileSync(new URL(f, import.meta.url), "utf8");
    assert.ok(t.includes(`${AT_WORK_OFF}=off`), f);
    assert.match(t, /hooks[^\n]*nothing of what you type[^\n]*(only to your own computer|never to a hosted server)/, f);
  }
});

test("a server started again still knows which pages a session worked on", async () => {
  const { createApp } = await import("../lib/http.mjs");
  const a = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Kept" }) })).json();
  const asker = askerOf("session-across-a-restart");
  await fetch(`${S.url}/api/artifacts/${a.id}/sheet`, { headers: { "x-openrender-session": "s-mcp-9", "x-openrender-agent": "Claude", "x-openrender-asker": asker } });
  await wait(3300);
  assert.ok(fs.existsSync(`${S.dataDir}/.at-work.json`));
  // the same data folder, a new server
  const app = createApp({ root: new URL("..", import.meta.url).pathname, dataDir: S.dataDir, canvasesDir: S.canvasesDir, watch: false, browser: null });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  const r = await (await fetch(`${url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker, state: "asked" }) })).json();
  await app.close();
  assert.equal(r.pages, 1);
});

test("reading a sheet says where: the range and the tab, or the tab", async () => {
  const csv = await (await fetch(`${S.url}/api/artifacts/import?file=bank.csv&title=Where`, { method: "POST", body: "Date,Amount\n2026-01-02,5\n" })).json();
  heard.length = 0;
  const as = { "x-openrender-session": "s-mcp-w", "x-openrender-agent": "Claude" };
  await fetch(`${S.url}/api/artifacts/${csv.id}/sheet/values?sheet=Where&range=b1:e122&read=1`, { headers: as });
  await wait(200);
  assert.deepEqual(heard.filter((e) => e.state === "reading").map((e) => e.where), ["B1:E122 on Where"], "the tab has the file's name");
  let t = 1e12;
  const L = createLive({ now: () => t });
  L.event({ type: "agent", state: "reading", where: "B1:E122 on Sheet1", agent: { name: "Claude", kind: "agent" } });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: true, where: "B1:E122 on Sheet1" });
  t += 7000;
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: false }, "then working, without a place");
});

test("reading a deck says which slide: a slide's file, or the deck read for one slide", async () => {
  const post = (p, b) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.json());
  const d = await post("/api/artifacts", { type: "slides", title: "Shed" });
  await post(`/api/artifacts/${d.id}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2>` },
    { op: "slide.add", id: "two", html: `<h2 class="t-h2">The ask</h2>` },
  ] });
  heard.length = 0;
  const as = { "x-openrender-session": "s-mcp-d", "x-openrender-agent": "Claude" };
  await fetch(`${S.url}/api/artifacts/${d.id}/files/project/slide-two.html`, { headers: as });
  await wait(100);
  await fetch(`${S.url}/api/artifacts/${d.id}/deck?slide=one&html=1`, { headers: as });
  await wait(100);
  await fetch(`${S.url}/api/artifacts/${d.id}/deck`, { headers: as });
  await wait(200);
  assert.deepEqual(heard.filter((e) => e.state === "reading" && e.id === d.id).map((e) => e.where ?? null), ["slide 2", "slide 1", null]);
  const L = createLive({ now: () => 1e12 });
  L.event({ type: "agent", state: "reading", where: "slide 2", agent: { name: "Claude", kind: "agent" } });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: true, where: "slide 2" });
});

// The commands as Claude Code runs them (through the shell): with no node on the PATH (Claude Code's own installer needs
// none), with a node too old to read the hook, or with nothing to do, each ends at once with nothing said, so Claude Code
// never shows a hook error on every message.
test("no node, an old node, or nothing to do: the hook commands end at once and say nothing", { skip: process.platform === "win32" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-hook-path-"));
  const run = (cmd, PATH) => new Promise((res) => {
    const t0 = Date.now(), p = spawn("/bin/sh", ["-c", cmd], { env: { ...ENV, PATH, CLAUDE_PLUGIN_ROOT: path.resolve(new URL("..", import.meta.url).pathname) }, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { out += d; });
    p.on("close", (code) => res({ code, out, ms: Date.now() - t0 }));
    p.stdin.end(JSON.stringify({ session_id: "never-used-openrender", hook_event_name: "Stop" }));
  });
  try {
    fs.mkdirSync(path.join(dir, "old"));
    fs.writeFileSync(path.join(dir, "old", "node"), "#!/bin/sh\necho 'SyntaxError: Unexpected token' >&2\nexit 1\n", { mode: 0o755 });
    fs.mkdirSync(path.join(dir, "real"));
    fs.symlinkSync(process.execPath, path.join(dir, "real", "node"));
    const h = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8")).hooks;
    for (const cmd of [h.UserPromptSubmit[0].hooks[0].command, h.Stop[0].hooks[0].command]) {
      for (const [what, PATH] of [["no node", path.join(dir, "none")], ["an old node", `${path.join(dir, "old")}:/bin:/usr/bin`], ["nothing to do", `${path.join(dir, "real")}:/bin:/usr/bin`]]) {
        const r = await run(cmd, PATH);
        assert.deepEqual([r.code, r.out], [0, ""], `${what}: ${cmd}`);
        assert.ok(r.ms < 1500, `${what}: ${r.ms} ms`);
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("where: with his message the agent is handed the slide he has in view on a deck it worked on, and nothing otherwise", async () => {
  const post = (p, b, h = {}) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) }).then((r) => r.json());
  const d = await post("/api/artifacts", { type: "slides", title: "Shed talk" });
  await post(`/api/artifacts/${d.id}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2>` },
    { op: "slide.add", id: "two", html: `<h2 class="t-h2">What it costs</h2>` },
  ] });
  const session = "a-session-on-a-deck", asker = askerOf(session);
  // nothing marked: the hook says nothing and asks nobody
  let h = await hook("where", session);
  assert.equal(h.code, 0); assert.equal(h.out, "");
  markSession(asker, S.url, ENV);
  // marked, but the session worked on no deck he has open: nothing
  h = await hook("where", session);
  assert.equal(h.out, "");
  // the agent read the deck; he is on slide two and just put a picture there
  await fetch(`${S.url}/api/artifacts/${d.id}/deck`, { headers: { "x-openrender-session": "s-mcp-where", "x-openrender-agent": "Claude", "x-openrender-asker": asker } });
  await post(`/api/artifacts/${d.id}/viewing`, { slide: "two", did: "Add picture" });
  h = await hook("where", session);
  assert.equal(h.code, 0);
  assert.match(h.out, new RegExp(`^OpenRender: The user has slide 2 \\(two\\) of ${d.id} in view now; their last step there: Add picture on slide 2, \\d+ s ago\\. .*change only it`));
  assert.ok(h.ms < 1500, `it took ${h.ms} ms`);
  assert.ok(!/add vat/.test(h.out), "nothing of what he typed");
  // his message before was sent on slide two (asked); now he is on slide one and sends another: slide one is meant
  await post("/api/agent/at-work", { asker, state: "asked" });
  await post(`/api/artifacts/${d.id}/viewing`, { slide: "one" });
  assert.match((await hook("where", session)).out, /^OpenRender: The user has slide 1 \(one\)/);
  // another session: nothing of this one's
  markSession(askerOf("another-session"), S.url, ENV);
  assert.equal((await hook("where", "another-session")).out, "");
  // the server answers only a hash
  assert.equal((await fetch(`${S.url}/api/agent/where`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker: "../x" }) })).status, 400);
  // Claude Code runs it with his message, and waits for it (its words go with the message)
  const hk = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8")).hooks.UserPromptSubmit[0].hooks;
  const w = hk.find((x) => /at-work\.mjs" where/.test(x.command));
  assert.ok(w, "a where hook"); assert.notEqual(w.async, true);
});

test("asked, then it goes to a render it hadn't worked on: that one shows it at work from then until done, also between its calls", async () => {
  const mk = async (title) => (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "design", title }) })).json();
  const old = await mk("Before"), fresh = await mk("New this turn");
  const asker = askerOf("7d1e0000-0000-4000-8000-00000000beef"), head = { "x-openrender-session": "s-mcp-7", "x-openrender-agent": "Claude", "x-openrender-asker": asker };
  await fetch(`${S.url}/api/artifacts/${old.id}/canvas`, { headers: head });
  await wait(100);
  heard.length = 0;
  await fetch(`${S.url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker, state: "asked" }) });
  assert.ok(await until(() => heard.some((e) => e.type === "agent" && e.state === "asked" && e.id === old.id)));
  // its first call on the new one: told asked there, once
  await fetch(`${S.url}/api/artifacts/${fresh.id}/canvas`, { headers: head });
  await fetch(`${S.url}/api/artifacts/${fresh.id}/canvas`, { headers: head });
  assert.ok(await until(() => heard.some((e) => e.type === "agent" && e.state === "asked" && e.id === fresh.id)));
  await wait(100);
  assert.equal(heard.filter((e) => e.type === "agent" && e.state === "asked" && e.id === fresh.id).length, 1);
  // done: both hear it
  heard.length = 0;
  await fetch(`${S.url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker, state: "done" }) });
  assert.ok(await until(() => [old.id, fresh.id].every((id) => heard.some((e) => e.type === "agent" && e.state === "done" && e.id === id))));
  // after done, a call is no turn: nothing said
  heard.length = 0;
  await fetch(`${S.url}/api/artifacts/${fresh.id}/canvas`, { headers: head });
  await wait(200);
  assert.deepEqual(heard.filter((e) => e.type === "agent" && e.state === "asked"), []);
  // asked before it went anywhere here: the first render it goes to is told
  const first = askerOf("7d1e0000-0000-4000-8000-00000000f00d"), other = await mk("First of the session");
  await fetch(`${S.url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker: first, state: "asked" }) });
  await fetch(`${S.url}/api/artifacts/${other.id}/canvas`, { headers: { ...head, "x-openrender-session": "s-mcp-8", "x-openrender-asker": first } });
  assert.ok(await until(() => heard.some((e) => e.type === "agent" && e.state === "asked" && e.id === other.id && e.agent.name === "Claude")));
});
