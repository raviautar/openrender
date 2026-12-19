// The hosted site's MCP (site/lib/supabase/agent.mjs) over the stand-in database: what an agent there reads about the
// tools, and that it sees and checks what it made, with the browser that function carries.
import { test } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

// The site's own packages aren't installed for these tests; nothing here makes a client of its own.
const none = `data:text/javascript,${encodeURIComponent("export const createClient = () => ({});")}`;
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (s, c, next) => (s === "@supabase/supabase-js" ? { url: ${JSON.stringify(none)}, shortCircuit: true } : next(s, c));`)}`);
const { createMcp } = await import("../site/lib/supabase/agent.mjs");

const agent = (t, opts) => {
  const site = hosted(t), ann = site.person("ann"), mcp = createMcp({ host: site.newHost(opts), repoRoot: ROOT, siteUrl: "https://site.example" });
  const rpc = async (method, params) => (await mcp.handle({ jsonrpc: "2.0", id: 1, method, params }, ann.ctx)).json.result;
  const raw = (name, args) => rpc("tools/call", { name, arguments: args });
  const call = async (name, args) => { const r = await raw(name, args), text = r.content.find((c) => c.type === "text").text; assert.ok(!r.isError, text); try { return JSON.parse(text); } catch { return text; } };
  return { rpc, raw, call };
};

test("hosted: nothing is remembered between calls, so the tools ask for the base, and a write without it is told how", async (t) => {
  const { rpc, raw, call } = agent(t);
  const { tools } = await rpc("tools/list");
  const base = tools.find((x) => x.name === "write_doc").inputSchema.properties.base.description;
  assert.match(base, /Always give it/);
  assert.doesNotMatch(JSON.stringify(tools), /last reads?'s? when left out/);
  const { id } = await call("create_artifact", { type: "doc", title: "T" });
  const first = await call("write_doc", { id, markdown: "One.\n" });
  const r = await raw("write_doc", { id, markdown: "Two.\n" });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /call write_doc again with the base/);
  await call("write_doc", { id, markdown: "Two.\n", base: first.base });
  assert.equal((await call("undo_change", { id, writes: 1 })).writes, 1);
  assert.match(await call("get_doc", { id }), /One\./);
});

const browser = findBrowser();
test("hosted: look_at gives a picture, and a dashboard nobody has open is run", { skip: !browser, timeout: 180000 }, async (t) => {
  const { raw, call } = agent(t, { browser: { path: browser, ready: async () => {} } });
  const d = await call("create_artifact", { type: "design", title: "D" });
  await call("add_board", { id: d.id, name: "Home", html: "<h1>Hello</h1>", w: 390, h: 844 });
  const r = await raw("look_at", { id: d.id, board: "Home" });
  assert.deepEqual(r.content.map((c) => c.type), ["image", "text"]);
  const dash = await call("create_artifact", { type: "data", title: "N" });
  await call("edit_dashboard", { id: dash.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>x</h1><script>boom()</script>" } }] });
  assert.match(await call("get_dashboard_report", { id: dash.id, wait_s: 5 }), /failed[\s\S]*boom is not defined/);
});
