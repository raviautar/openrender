// The moment the person asks an agent something, the pages it worked on in the last half hour show it at work, before its
// first call: Claude Code's hooks (hooks/hooks.json, bin/at-work.mjs) say asked and done, and the MCP server's calls carry
// the same session as a hash (x-openrender-asker). Another session's, or one too old, shows nothing. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { startServer } from "./helpers.mjs";
import { createLive } from "../viewer/agent-live.js";
import { askerOf } from "../lib/asker.mjs";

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
// the hook as Claude Code runs it: the hook's JSON on stdin, the server named in the environment
const hook = (state, session) => new Promise((res) => {
  const p = spawn(process.execPath, [new URL("../bin/at-work.mjs", import.meta.url).pathname, state], { env: { ...process.env, OPENRENDER_URL: S.url }, stdio: ["pipe", "pipe", "pipe"] });
  let out = ""; p.stdout.on("data", (d) => { out += d; });
  p.on("close", (code) => res({ code, out }));
  p.stdin.end(JSON.stringify({ session_id: session, hook_event_name: state === "done" ? "Stop" : "UserPromptSubmit", prompt: "add vat" }));
});

test("asked: the sheet the session worked on shows it at work at once; done ends it; another session shows nothing", async () => {
  const a = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Café year" }) })).json();
  const b = await (await fetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "sheet", title: "Other" }) })).json();
  const asker = askerOf("2f6c1a9e-0000-4000-8000-00000000c0fe");
  await fetch(`${S.url}/api/artifacts/${a.id}/sheet`, { headers: { "x-openrender-session": "s-mcp-1", "x-openrender-agent": "Claude", "x-openrender-asker": asker } });
  await fetch(`${S.url}/api/artifacts/${b.id}/sheet`, { headers: { "x-openrender-session": "s-mcp-2", "x-openrender-agent": "Claude", "x-openrender-asker": askerOf("another-session") } });
  await wait(200);
  heard.length = 0;
  const t0 = Date.now(), h = await hook("asked", "2f6c1a9e-0000-4000-8000-00000000c0fe");
  assert.equal(h.code, 0); assert.equal(h.out, "", "the hook says nothing to Claude");
  await wait(200);
  const asked = heard.filter((e) => e.type === "agent" && e.state === "asked");
  assert.deepEqual(asked.map((e) => [e.id, e.agent.name]), [[a.id, "Claude"]], "only the sheet this session worked on");
  assert.ok(Date.now() - t0 < 3000, "within 3 s of his message");
  heard.length = 0;
  await hook("done", "2f6c1a9e-0000-4000-8000-00000000c0fe");
  await wait(200);
  assert.ok(heard.some((e) => e.type === "agent" && e.state === "done" && e.id === a.id), "done: the sign goes");
  heard.length = 0;
  await hook("asked", "a-session-that-did-nothing-here");
  await wait(200);
  assert.equal(heard.filter((e) => e.type === "agent").length, 0);
  // a server that isn't there: the hook still ends at once, quietly
  const p = spawn(process.execPath, [new URL("../bin/at-work.mjs", import.meta.url).pathname, "asked"], { env: { ...process.env, OPENRENDER_URL: "http://127.0.0.1:9" }, stdio: ["pipe", "ignore", "ignore"] });
  const t1 = Date.now(); p.stdin.end(JSON.stringify({ session_id: "x" }));
  assert.equal(await new Promise((r) => p.on("close", r)), 0); assert.ok(Date.now() - t1 < 2500);
  assert.equal((await fetch(`${S.url}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asker: "nope", state: "asked" }) })).status, 400);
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
  L.event({ type: "agent", state: "done", agent: claude });
  t += 2000;
  assert.equal(L.view().reading, null, "done: gone");
  // asked and never done (its Stop hook didn't run): gone after ten minutes
  L.event({ type: "agent", state: "asked", agent: claude });
  t += 9 * 60000;
  assert.ok(L.view().reading);
  t += 2 * 60000;
  assert.equal(L.view().reading, null);
});

test("Claude Code runs the hooks: UserPromptSubmit says asked, Stop says done", () => {
  const h = JSON.parse(fs.readFileSync(new URL("../hooks/hooks.json", import.meta.url), "utf8")).hooks;
  assert.match(h.UserPromptSubmit[0].hooks[0].command, /bin\/at-work\.mjs" asked$/);
  assert.match(h.Stop[0].hooks[0].command, /bin\/at-work\.mjs" done$/);
  assert.match(fs.readFileSync(new URL("../mcp/server.mjs", import.meta.url), "utf8"), /"x-openrender-asker": ASKER/);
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
  await fetch(`${S.url}/api/artifacts/${csv.id}/sheet/values?sheet=Sheet1&range=b1:e122&read=1`, { headers: as });
  await wait(200);
  assert.deepEqual(heard.filter((e) => e.state === "reading").map((e) => e.where), ["B1:E122 on Sheet1"]);
  let t = 1e12;
  const L = createLive({ now: () => t });
  L.event({ type: "agent", state: "reading", where: "B1:E122 on Sheet1", agent: { name: "Claude", kind: "agent" } });
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: true, where: "B1:E122 on Sheet1" });
  t += 7000;
  assert.deepEqual(L.view().reading, { names: ["Claude"], fresh: false }, "then working, without a place");
});
