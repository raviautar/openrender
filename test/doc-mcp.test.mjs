// The MCP doc tools over stdio: create a doc, read and write it, edit and suggest, versions and restore, a new tab.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT, ageLastVersion } from "./helpers.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", next = 1, stderr = "";
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  p.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    const t = setTimeout(() => reject(new Error(`no answer to ${method}; stderr: ${stderr}`)), 8000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
  });
  return {
    request,
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async tool(name, args) {
      const m = await request("tools/call", { name, arguments: args });
      assert.ok(m.result, JSON.stringify(m));
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    end() { p.stdin.end(); return exited; },
  };
}

let S, C;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });

const body = (text) => text.split("\n---\n").slice(1).join("\n---\n");

test("the doc tools are listed, and create_artifact makes a doc", async () => {
  const list = (await C.request("tools/list")).result.tools.map((t) => t.name);
  for (const n of ["get_doc", "write_doc", "edit_doc", "suggest_doc", "list_versions", "restore_version"]) assert.ok(list.includes(n), n);
  const ca = (await C.request("tools/list")).result.tools.find((t) => t.name === "create_artifact");
  assert.ok(JSON.stringify(ca.inputSchema).includes("doc"));
  const a = await C.ok("create_artifact", { type: "doc", title: "Agent doc" });
  assert.equal(a.type, "doc");
});

test("write_doc, get_doc, edit_doc and a new tab", async () => {
  const a = await C.ok("create_artifact", { type: "doc", title: "Plan" });
  await C.ok("write_doc", { id: a.id, markdown: "# Goals\n\nShip docs.\n\n## Risks\n\nTime.\n" });
  let got = (await C.tool("get_doc", { id: a.id })).text;
  assert.match(got, /Tab t1/);
  assert.equal(body(got), "# Goals\n\nShip docs.\n\n## Risks\n\nTime.\n");
  await C.ok("edit_doc", { id: a.id, edits: [{ find: "Ship docs.", replace: "Ship docs this week." }, { after_heading: "Risks", insert: "- scope" }] });
  got = body((await C.tool("get_doc", { id: a.id })).text);
  assert.match(got, /Ship docs this week\./);
  assert.match(got, /## Risks\n\n- scope/);
  const bad = await C.tool("edit_doc", { id: a.id, edits: [{ find: "nowhere", replace: "x" }] });
  assert.equal(bad.isError, true);
  await C.ok("write_doc", { id: a.id, tab: "new", title: "Notes", markdown: "Second tab.\n" });
  got = (await C.tool("get_doc", { id: a.id, tab: "Notes" })).text;
  assert.equal(body(got), "Second tab.\n");
  assert.match(got, /Notes/);
});

test("a chart through the tools: written, one number changed, its id kept, what is wrong said; the page and plain text", async () => {
  const a = await C.ok("create_artifact", { type: "doc", title: "Numbers" });
  const chart = "```chart\ntype: line\ntitle: Signups\nid: s1\n\nMonth,People\nJan,40\nFeb,60\n```\n";
  const w = await C.ok("write_doc", { id: a.id, markdown: `Words.\n\n${chart}` });
  assert.ok(!w.problems?.length);
  const e = await C.ok("edit_doc", { id: a.id, edits: [{ find: "Feb,60", replace: "Feb,75" }] });
  assert.ok(!e.problems?.length);
  assert.equal(body((await C.tool("get_doc", { id: a.id })).text), `Words.\n\n${chart.replace("Feb,60", "Feb,75")}`);
  const bad = await C.ok("edit_doc", { id: a.id, edits: [{ append: "```chart\ntype: bar\ntitle: Nothing here\n\nA,B\nx,none\n```" }] });
  assert.equal(bad.problems.length, 1);
  assert.equal(bad.problems[0].name, "Nothing here");
  await C.ok("suggest_doc", { id: a.id, edits: [{ find: "Jan,40", replace: "Jan,41" }] });
  const got = (await C.tool("get_doc", { id: a.id, suggestions: true })).text;
  assert.match(got, /Jan,40/);
  assert.match(got, /41/);
  await C.ok("set_doc_page", { id: a.id, wide: true });
  const info = await (await fetch(`${S.url}/api/artifacts/${a.id}/doc`)).json();
  assert.equal(info.wide, true);
  const txt = (await C.tool("export_doc", { id: a.id })).text;
  assert.match(txt, /Signups/);
  assert.ok(!txt.includes("```"));
});

test("suggest_doc leaves the text and lists the suggestion", async () => {
  const a = await C.ok("create_artifact", { type: "doc", title: "Review" });
  await C.ok("write_doc", { id: a.id, markdown: "Alpha.\n\nBeta.\n" });
  await C.ok("suggest_doc", { id: a.id, edits: [{ find: "Beta.", replace: "Beta, better." }] });
  const got = (await C.tool("get_doc", { id: a.id, suggestions: true })).text;
  assert.match(got, /Alpha\.\n\nBeta\.\n/);
  assert.match(got, /better/);
  assert.match(got, /1 suggestion/);
});

test("list_versions and restore_version", async () => {
  const a = await C.ok("create_artifact", { type: "doc", title: "History" });
  await C.ok("write_doc", { id: a.id, markdown: "First text.\n" });
  // A person's write more than a minute after the agent's makes a second version.
  ageLastVersion(S.dataDir, a.id, "doc/.history");
  const h = (await (await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`)).json()).hash;
  await fetch(`${S.url}/api/artifacts/${a.id}/doc/tabs/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "Second text.\n", base: h }) });
  const vs = await C.ok("list_versions", { id: a.id });
  const list = Array.isArray(vs) ? vs : vs.versions;
  assert.ok(list.length >= 2);
  assert.equal(list[0].current, true);
  assert.equal(list[0].kind, "person");
  const agentV = list.find((v) => v.kind === "agent");
  assert.ok(agentV, JSON.stringify(list));
  await C.ok("restore_version", { id: a.id, version: agentV.version });
  assert.equal(body((await C.tool("get_doc", { id: a.id })).text), "First text.\n");
});
