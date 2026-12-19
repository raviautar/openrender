// What agents changed, from the agent's side: list_changes and undo_change (MCP), openrender changes and undo (CLI),
// and the MCP server telling two agents of one name apart.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T, name = "Claude";
let clock = Date.parse("2026-12-19T09:00:00Z");
before(async () => {
  S = await startServer({ watch: false, versionClock: () => clock });
  const client = {
    async call(method, p, body) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok) throw Object.assign(new ToolError(j?.error), { data: j });
      return j;
    },
  };
  T = makeTools({ client, link: (p) => "http://localhost:4398" + p, agent: () => name });
});
after(async () => { await S?.stop(); });

const tool = async (n, args) => { const t = await T.call(n, args); try { return JSON.parse(t); } catch { return t; } };
const http = async (method, p, body) => (await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();
const cli = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Claude" } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err }));
  p.stdin.end();
});
const text = async (id) => (await http("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
const type = async (id, f) => http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: f(await text(id)) });

async function doc() {
  const { id } = await http("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Intro.\n\nMiddle.\n\nEnd.\n" });
  clock += 10 * 60000;
  await T.call("edit_doc", { id, edits: [{ find: "Middle.", replace: "The agent's middle." }, { find: "End.", replace: "The agent's end." }] });
  return id;
}

test("an agent lists what it changed and takes it back alone, then takes that undo back", async () => {
  const id = await doc();
  await type(id, (m) => m.replace("Intro.", "Intro, by the person."));
  const [c] = await tool("list_changes", { id });
  assert.equal(c.by, "Claude");
  assert.equal(c.what, "2 paragraphs changed");
  const full = await tool("list_changes", { id, change: c.change });
  assert.deepEqual(full.parts.map((p) => [p.before, p.after]), [["Middle.", "The agent's middle."], ["End.", "The agent's end."]]);
  const r = await tool("undo_change", { id });
  assert.equal(await text(id), "Intro, by the person.\n\nMiddle.\n\nEnd.\n");
  assert.ok(r.version && r.change);
  assert.match((await tool("list_changes", { id })).find((x) => x.change === c.change).undone, /by Claude/);
  await tool("undo_change", { id, change: r.change });
  assert.equal(await text(id), "Intro, by the person.\n\nThe agent's middle.\n\nThe agent's end.\n");
});

test("where the person edited the same words the agent is told, nothing is undone, and it calls again with what they chose", async () => {
  const id = await doc();
  await type(id, (m) => m.replace("The agent's middle.", "The agent's good middle."));
  const before = await text(id);
  const e = await T.call("undo_change", { id }).then(() => null, (x) => x);
  assert.ok(e instanceof ToolError);
  assert.match(e.message, /Nothing was undone/);
  assert.match(e.message, /it says now: .*good middle/);
  const change = /change: "(c[0-9a-f]+)"/.exec(e.message)?.[1], key = /^- (\S+): /m.exec(e.message)?.[1];
  assert.ok(change, `it names the change: ${e.message}`);
  assert.equal(await text(id), before);
  await tool("undo_change", { id, change, overlaps: { [key]: "keep" } });
  assert.equal(await text(id), "Intro.\n\nThe agent's good middle.\n\nEnd.\n");
});

test("an agent undoes its own latest change, not another agent's", async () => {
  const id = await doc();
  name = "Codex";
  try {
    await assert.rejects(T.call("undo_change", { id }), /Codex has no change here/);
    clock += 1000;
    await T.call("edit_doc", { id, edits: [{ find: "Intro.", replace: "Intro by Codex." }] });
    await tool("undo_change", { id });
  } finally { name = "Claude"; }
  assert.equal(await text(id), "Intro.\n\nThe agent's middle.\n\nThe agent's end.\n");
});

test("the CLI: openrender changes and openrender undo, with --keep where someone edited since", async () => {
  const id = await doc();
  const list = await cli(["changes", id]);
  assert.equal(list.code, 0, list.err);
  assert.match(list.out, /^c[0-9a-f]+\t.*Claude.*2 paragraphs changed/m);
  await type(id, (m) => m.replace("The agent's end.", "The agent's end, longer."));
  const no = await cli(["undo", id]);
  assert.equal(no.code, 1);
  assert.match(no.err, /Nothing was undone/);
  assert.match(no.err, /--keep/);
  const yes = await cli(["undo", id, "--keep"]);
  assert.equal(yes.code, 0, yes.err);
  assert.equal(await text(id), "Intro.\n\nMiddle.\n\nThe agent's end, longer.\n");
});

test("the MCP server sends its own session, so two agents of one name keep apart", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "doc", title: "Two" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "One.\n\nTwo.\n" });
  clock += 10 * 60000;
  const server = () => {
    const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Claude" } });
    let buf = "", n = 0;
    const waits = new Map();
    p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l); waits.get(m.id)?.(m); } });
    const send = (method, params) => new Promise((r) => { const k = ++n; waits.set(k, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: k, method, params }) + "\n"); });
    return { call: async (t, args) => (await send("tools/call", { name: t, arguments: args })).result, start: () => send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }), stop: () => p.kill() };
  };
  const a = server(), b = server();
  try {
    await a.start(); await b.start();
    const w = await a.call("edit_doc", { id, edits: [{ find: "One.", replace: "One by A." }] });
    assert.ok(!w.isError, JSON.stringify(w));
    await b.call("edit_doc", { id, edits: [{ find: "Two.", replace: "Two by B." }] });
    assert.equal((await tool("list_changes", { id })).length, 2);
    const u = await a.call("undo_change", { id });
    assert.ok(!u.isError, JSON.stringify(u));
    assert.equal(await text(id), "One.\n\nTwo by B.\n");
  } finally { a.stop(); b.stop(); }
});
