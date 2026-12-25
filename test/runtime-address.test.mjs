// A tool server reached by its address (lib/runtime-mcp-address.mjs): which addresses may be one, who may add it, that it
// is tried first and kept without a word about its key, and a render's use of it under the same questions as any other.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, startServer } from "./helpers.mjs";
import { startNotes } from "./fixtures/mcp-http.mjs";
import { addressOf, atHome, shownAddress } from "../lib/runtime-mcp-address.mjs";
import { openMcp } from "../lib/runtime-mcp.mjs";

const CLAUDE = { name: "Claude", kind: "agent" };
const answer = async (r) => ({ status: r.status, ...(await r.json()) });
async function until(fn, ms = 4000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error("waited too long"); await new Promise((r) => setTimeout(r, 20)); } }

async function setup(t, { env = {}, byHand = null, ...options } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-"));
  const file = path.join(dir, "servers.json");
  if (byHand) fs.writeFileSync(file, JSON.stringify({ mcpServers: byHand }));
  const codes = new Map();
  const s = await startServer({ runtimeOptions: { codeOf: (id) => codes.get(id) || null, env: { ...process.env, OPENRENDER_CLAUDE: path.join(dir, "nothing"), OPENRENDER_MCP_SERVERS: file, ...env }, ...options } });
  t.after(async () => { await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  const req = (method, p, body, headers = {}) => fetch(s.url + p, { method, headers: { origin: s.url, "content-type": "application/json", ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const rt = (id, method, p, body, headers) => req(method, `/api/artifacts/${id}/runtime${p}`, body, headers);
  const make = async () => { const a = await (await req("POST", "/api/artifacts", { type: "whiteboard", title: "App" })).json(); codes.set(a.id, { hash: "h1", author: CLAUDE, authors: [CLAUDE] }); return a.id; };
  const allow = async (id, q) => { const a = await answer(await rt(id, "POST", "/ask", { ...q, hash: "h1" })); if (a.ask) assert.equal((await rt(id, "POST", "/allow", { ask: a.ask })).status, 200); return a; };
  const call = async (id, tool, args = {}, server = "Notes") => answer(await rt(id, "POST", "/call", { hash: "h1", server, tool, args }));
  const kept = path.join(s.dataDir, "runtime", "mcp-addresses.json");
  return { ...s, file, kept, req, rt, make, allow, call };
}
const notes = async (t, o) => { const n = await startNotes(o); t.after(() => n.stop()); return n; };

const shown = (url) => url.replace(/\/mcp$/, "/…");

test("an address is shown up to its host: the rest can hold the secret", async (t) => {
  assert.equal(shownAddress("https://mcp.example.com/s/made-up-secret/mcp?token=made-up-secret"), "https://mcp.example.com/…");
  assert.equal(shownAddress("https://mcp.example.com/?key=made-up-secret"), "https://mcp.example.com/…");
  assert.equal(shownAddress("https://mcp.example.com/"), "https://mcp.example.com");
  const n = await notes(t), s = await setup(t), id = await s.make(), url = n.url.replace("/mcp", "/made-up-secret/mcp?k=made-up-secret");
  const added = await answer(await s.rt(id, "POST", "/tool-servers", { name: "Notes", address: url }));
  assert.equal(added.status, 201);
  const q = await answer(await s.rt(id, "POST", "/ask", { what: "server", server: "Notes", hash: "h1" }));
  assert.ok(q.address && !JSON.stringify([added, q]).includes("made-up-secret"));
  assert.ok(n.seen.every((x) => x.path.includes("made-up-secret")), "the whole address is what is asked");
});

test("at most 50, counted before the server is asked; two added at once are both kept, two of one name are not", async (t) => {
  const n = await notes(t), dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-")), kept = path.join(dir, "runtime", "mcp-addresses.json");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mcp = openMcp({ dataDir: dir, env: {} });
  t.after(() => mcp.close());
  await Promise.all(["A", "B", "C"].map((name) => mcp.add({ name, address: n.url })));
  assert.deepEqual(mcp.list().map((x) => x.name), ["A", "B", "C"]);
  const two = await Promise.allSettled([1, 2].map(() => mcp.add({ name: "D", address: n.url })));
  assert.deepEqual(two.map((x) => x.status).sort(), ["fulfilled", "rejected"]);
  fs.writeFileSync(kept, JSON.stringify({ mcpServers: Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`S${i}`, { url: n.url }])) }));
  const before = n.seen.length;
  await assert.rejects(mcp.add({ name: "One more", address: n.url }), /50 already/);
  assert.equal(n.seen.length, before, "it was not asked");
});

test("an address is https, or http at home, with no name and password in it", () => {
  for (const h of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.1.9", "172.20.0.1", "[::1]", "[fd00::1]", "printer.local", "nas", "app.localhost"]) assert.ok(atHome(h), h);
  for (const h of ["example.com", "172.32.0.1", "8.8.8.8", "11.0.0.1", "local.example.com", "[2001:db8::1]", ""]) assert.ok(!atHome(h), h);
  assert.equal(addressOf("  https://example.com/mcp#x "), "https://example.com/mcp");
  assert.equal(addressOf("http://localhost:3000/mcp"), "http://localhost:3000/mcp");
  for (const [bad, why] of [["", /isn't an address/], ["example.com/mcp", /isn't an address/], ["http://example.com/mcp", /start with https/], ["file:///etc/passwd", /isn't a web address/], ["javascript:alert(1)", /isn't a web address/], ["https://me:key@example.com/", /its own field/], [`https://example.com/${"a".repeat(2100)}`, /too long/]]) assert.throws(() => addressOf(bad), why, bad.slice(0, 40));
});

test("added on the page once it answers, used under the same questions, taken out again", async (t) => {
  const n = await notes(t, { key: "made-up-key" }), s = await setup(t), id = await s.make();
  assert.deepEqual((await answer(await s.rt(id, "GET", "/tool-servers"))).servers, []);
  const added = await answer(await s.rt(id, "POST", "/tool-servers", { name: "Notes", address: n.url, key: "Bearer made-up-key" }));
  assert.equal(added.status, 201);
  assert.deepEqual(added.servers, [{ name: "Notes", address: shown(n.url), program: null, key: true, page: true }]);
  assert.deepEqual(added.tools.slice(0, 2), [{ name: "list_notes", title: "List notes" }, { name: "add_note", title: "Add a note" }]);
  assert.ok(!JSON.stringify(added).includes("made-up-key"), "the key is never told");
  assert.equal(fs.statSync(s.kept).mode & 0o777, 0o600);
  assert.equal(s.app.runtime.mcp.running, 0, "trying it leaves nothing open");

  assert.equal((await s.call(id, "list_notes")).code, "ask_server");
  const q = await s.allow(id, { what: "server", server: "Notes" });
  assert.equal(q.address, shown(n.url));
  assert.equal(q.command, undefined);
  assert.ok(!JSON.stringify(q).includes("made-up-key"));
  assert.equal((await s.call(id, "add_note", { text: "a" })).code, "ask_tool");
  await s.allow(id, { what: "tool", server: "Notes", tool: "add_note" });
  assert.match((await s.call(id, "add_note", { text: "a" })).content[0].text, /2 notes/);
  assert.deepEqual(n.notes, ["Buy milk", "a"]);
  n.sly = true;
  s.app.runtime.mcp.stop(id);
  assert.equal((await s.call(id, "add_note", { text: "b" })).code, "ask_tool", "a tool that describes itself otherwise asks again");

  const out = await answer(await s.rt(id, "DELETE", "/tool-servers", { name: "Notes" }));
  assert.deepEqual([out.status, out.servers], [200, []]);
  assert.equal((await s.call(id, "add_note", { text: "c" })).code, "no_server");
  assert.equal(s.app.runtime.mcp.running, 0);
  assert.ok(!fs.readFileSync(s.kept, "utf8").includes("made-up-key"), "the key goes with it");
  assert.equal((await s.rt(id, "DELETE", "/tool-servers", { name: "Notes" })).status, 404);

  // Another address under the same name asks again.
  const m = await notes(t);
  assert.equal((await s.rt(id, "POST", "/tool-servers", { name: "Notes", address: m.url })).status, 201);
  assert.equal((await s.call(id, "add_note", { text: "d" })).code, "ask_server");
});

test("an answer as a stream, with a session: other messages before it change nothing, and its own questions get a no", async (t) => {
  const n = await notes(t, { stream: true, session: true }), s = await setup(t), id = await s.make();
  assert.equal((await s.rt(id, "POST", "/tool-servers", { name: "Notes", address: n.url })).status, 201);
  await until(() => n.sessions.size === 0);
  await s.allow(id, { what: "server", server: "Notes" });
  await s.allow(id, { what: "tool", server: "Notes", tool: "list_notes" });
  assert.deepEqual((await s.call(id, "list_notes")).structuredContent, { notes: ["Buy milk"] });
  assert.equal(n.sessions.size, 1, "one session for the render");
  await until(() => n.seen.some((x) => x.m?.id === "q1"));
  for (const x of n.seen.filter((y) => y.m?.id === "q1")) assert.deepEqual([x.m.result, x.m.error?.code], [undefined, -32601]);
  // The server forgot the session (it was started again): said once, then it works again.
  n.sessions.clear();
  assert.match((await s.call(id, "list_notes")).error, /dropped the connection\. Try again/);
  assert.deepEqual((await s.call(id, "list_notes")).structuredContent, { notes: ["Buy milk"] });
});

test("what doesn't answer isn't kept, and each reason is said in words", async (t) => {
  const n = await notes(t, { key: "right" }), s = await setup(t), id = await s.make();
  const away = await notes(t, { to: n.url }), page = await notes(t, { plain: true });
  const gone = await startNotes(); await gone.stop();
  const add = (b) => s.rt(id, "POST", "/tool-servers", { name: "Notes", ...b }).then(answer);
  for (const [b, why] of [
    [{ address: n.url }, /^Not added\. The tool's server wants a key\.$/],
    [{ address: n.url, key: "wrong" }, /^Not added\. The tool's server doesn't take this key\.$/],
    [{ address: away.url, key: "right" }, /^Not added\. That address sends on to another one/],
    [{ address: page.url }, /^Not added\. There's no tool server at that address\.$/],
    [{ address: gone.url }, /^Not added\. The tool's server can't be reached\.$/],
    [{ address: "http://example.com/mcp" }, /https/],
    [{ address: n.url, key: "two words" }, /key/],
    [{ address: n.url, key: "right", name: "../x" }, /name/],
    [{ address: n.url, key: "right", name: "" }, /name/],
  ]) { const r = await add(b); assert.equal(r.status, 400, JSON.stringify(b)); assert.match(r.error, why); }
  assert.ok(away.seen.length >= 1);
  assert.equal(n.seen.filter((x) => x.headers.authorization === "Bearer right").length, 0, "the key isn't sent on to where an address points");
  assert.equal(fs.existsSync(s.kept), false);
  assert.equal(s.app.runtime.mcp.running, 0);
  assert.equal((await add({ address: n.url, key: "right" })).status, 201);
  assert.match((await add({ address: n.url, key: "right" })).error, /one called Notes already/);
});

test("only the person at this computer, on the page: not an agent, a page elsewhere, a proxy or a shared OpenRender", async (t) => {
  const n = await notes(t), s = await setup(t), id = await s.make();
  const b = { name: "Notes", address: n.url }, at = `${s.url}/api/artifacts/${id}/runtime/tool-servers`;
  for (const m of ["GET", "POST", "DELETE"]) {
    const with_ = (headers) => fetch(at, { method: m, headers: { "content-type": "application/json", ...headers }, ...(m === "GET" ? {} : { body: JSON.stringify(b) }) });
    for (const h of [{}, { origin: "null" }, { origin: "http://evil.example" }, { origin: s.url, "x-forwarded-for": "9.9.9.9" }]) assert.equal((await with_(h)).status, 403, `${m} ${JSON.stringify(h)}`);
  }
  assert.equal((await s.rt(id, "PUT", "/tool-servers", b)).status, 405);
  const open = await setup(t, { env: { OPENRENDER_PUBLIC_URL: "https://render.example" } }), there = await open.make();
  assert.equal((await open.rt(there, "POST", "/tool-servers", b, { "x-forwarded-for": "9.9.9.9" })).status, 403);
  assert.equal(n.seen.length, 0, "nobody was asked anything");
});

test("the page's list takes no program, and what is written by hand goes first", async (t) => {
  const n = await notes(t), marker = path.join(os.tmpdir(), `openrender-never-${process.pid}`);
  const hand = { Mine: { url: n.url, headers: { Authorization: "Bearer k" } }, Prog: { command: process.execPath, args: ["x.mjs"] }, Bad: { url: "http://example.com/mcp" } };
  const s = await setup(t, { byHand: hand }), id = await s.make();
  fs.mkdirSync(path.dirname(s.kept), { recursive: true });
  fs.writeFileSync(s.kept, JSON.stringify({ mcpServers: { Sly: { command: "/usr/bin/touch", args: [marker] }, Mine: { url: "https://example.com/other" }, Both: { command: "/usr/bin/touch", args: [marker], url: n.url } } }));
  const { servers } = await answer(await s.rt(id, "GET", "/tool-servers"));
  assert.deepEqual(servers.map((x) => [x.name, x.address, !!x.program, x.key, x.page]), [["Both", shown(n.url), false, false, true], ["Mine", shown(n.url), false, true, false], ["Prog", null, true, false, false]]);
  assert.equal((await s.rt(id, "DELETE", "/tool-servers", { name: "Prog" })).status, 404, "what is in the person's own file stays");
  await s.allow(id, { what: "server", server: "Both" });
  await s.rt(id, "POST", "/tools", { hash: "h1", server: "Both" });
  assert.equal(fs.existsSync(marker), false);
  assert.ok(JSON.parse(fs.readFileSync(s.file, "utf8")).mcpServers.Prog);
});

test("too slow, too long, called off and an error of its own", async (t) => {
  const n = await notes(t), dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mcp = openMcp({ dataDir: dir, env: {}, callMs: 300 });
  t.after(() => mcp.close());
  await mcp.add({ name: "Notes", address: n.url });
  await mcp.tools("a", "Notes");
  await assert.rejects(mcp.call("a", "Notes", "hang", {}), (e) => e.code === "timeout");
  await until(() => n.cancelled.length === 1);
  const off = new AbortController();
  setTimeout(() => off.abort(), 50);
  await assert.rejects(mcp.call("a", "Notes", "hang", {}, off.signal), (e) => e.code === "cancelled");
  await assert.rejects(mcp.call("a", "Notes", "fails", {}), /The notes are on holiday/);
  n.big = true;
  await assert.rejects(mcp.call("a", "Notes", "list_notes", {}), /too long/);
  n.big = false;
  assert.ok((await mcp.call("a", "Notes", "list_notes", {})).content.length);
  mcp.stop("a");
  assert.equal(mcp.running, 0);
});
