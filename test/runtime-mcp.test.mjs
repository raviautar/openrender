// What a render saved, as an agent reaches it: the MCP tools and the CLI, and that neither can allow a render anything.

import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, TOOLS } from "../mcp/tools.mjs";

async function setup(t) {
  const s = await startServer();
  t.after(() => s.stop());
  const call = async (method, p, body, { raw = false } = {}) => {
    const r = await fetch(s.url + p, { method, ...(body != null ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw new Error((await r.json()).error);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  };
  const tools = makeTools({ client: { call }, link: (p) => s.url + p, agent: () => "Claude" });
  const { id } = await call("POST", "/api/artifacts", { type: "data", title: "D" });
  return { ...s, call, tools, id };
}

test("an agent reads, loads and clears a render's saved data", async (t) => {
  const { tools, id } = await setup(t);
  await tools.call("set_render_storage", { id, entries: { todos: "[1,2]", "todo:old": "x" } });
  await tools.call("set_render_storage", { id, entries: { votes: "{}" }, scope: "shared" });
  const o = JSON.parse(await tools.call("get_render_storage", { id }));
  assert.deepEqual([o.personal.map((e) => e.key), o.shared.map((e) => e.key)], [["todo:old", "todos"], ["votes"]]);
  assert.deepEqual(o.allowed, { claude: false, files: false, servers: [] });
  assert.equal(await tools.call("get_render_storage", { id, key: "todos" }), "[1,2]");
  await tools.call("set_render_storage", { id, entries: { "todo:old": null } });
  assert.deepEqual(JSON.parse(await tools.call("get_render_storage", { id, scope: "personal" })).personal.map((e) => e.key), ["todos"]);
  await assert.rejects(tools.call("set_render_storage", { id, entries: { a: { b: 1 } } }), /isn't text/);
  await assert.rejects(tools.call("get_render_storage", { id, key: "nope" }), /Nothing is saved/);
  assert.match(await tools.call("clear_render_storage", { id, scope: "all" }), /Cleared 2 .*undo: true\} brings them back/);
  // cleared by mistake: it comes back, but not over what was saved since
  assert.match(await tools.call("clear_render_storage", { id, scope: "all" }), /Cleared 0/);
  await tools.call("set_render_storage", { id, entries: { todos: "[9]" } });
  assert.match(await tools.call("clear_render_storage", { id, undo: true }), /Brought back 1 saved entry\. 1 had been saved again/);
  assert.equal(await tools.call("get_render_storage", { id, key: "votes", scope: "shared" }), "{}");
  assert.equal(await tools.call("get_render_storage", { id, key: "todos" }), "[9]");
  // and what it took out before that, then nothing
  assert.equal(await tools.call("clear_render_storage", { id, undo: true }), "Brought back 1 saved entry.");
  assert.equal(await tools.call("get_render_storage", { id, key: "todo:old" }), "x");
  await assert.rejects(tools.call("clear_render_storage", { id, undo: true }), /Nothing that was cleared/);
  await assert.rejects(tools.call("clear_render_storage", { id }), /scope is personal, shared or all/);
});

test("no tool allows a render anything, and the route refuses an agent", async (t) => {
  const { call, id } = await setup(t);
  assert.deepEqual(TOOLS.filter((x) => /allow|permit|grant/.test(x.name)), []);
  await assert.rejects(call("POST", `/api/artifacts/${id}/runtime/ask`, { what: "claude", hash: "x" }), /Only the person/);
  await assert.rejects(call("DELETE", `/api/artifacts/${id}/runtime/allow`, {}), /Only the person/);
});

test("the CLI: storage, storage-set, storage-clear", async (t) => {
  const { url, id } = await setup(t);
  const oa = (args, input = "") => new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: url } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.on("close", (code) => resolve({ code, out }));
    p.stdin.end(input);
  });
  assert.equal((await oa(["storage-set", id, "votes", "--shared"], "{\"a\":1}")).code, 0);
  assert.match((await oa(["storage", id])).out, /shared\tvotes/);
  assert.equal((await oa(["storage", id, "votes", "--shared"])).out.trim(), "{\"a\":1}");
  assert.match((await oa(["storage-clear", id, "all"])).out, /cleared 1/);
  assert.match((await oa(["storage", id])).out, /nothing saved/);
  assert.match((await oa(["storage-clear", id, "--undo"])).out, /brought back 1 saved entry$/m);
  assert.match((await oa(["storage", id])).out, /shared\tvotes/);
});
