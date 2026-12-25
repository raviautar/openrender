// The design system a new design or deck starts on: asked for when it is made, or the default (lib/defaults.mjs); for
// people over HTTP, for agents through the MCP tools and the CLI; and the render says which one it uses.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S, harbor;
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j;
};
const make = (type, more = {}) => call("POST", "/api/artifacts", { type, ...more });
before(async () => { S = await startServer({ watch: false }); harbor = await make("design-system", { title: "Harbor" }); });
after(async () => { await S.stop(); });

test("with no default nothing changes; one asked for is used, and one that isn't there makes nothing", async () => {
  assert.deepEqual(await call("GET", "/api/defaults"), { designSystem: null });
  assert.equal(fs.existsSync(path.join(S.dataDir, "defaults.json")), false);
  for (const t of ["design", "slides", "doc"]) assert.equal((await make(t)).designSystem, undefined);
  const a = await make("slides", { designSystem: harbor.id });
  assert.equal(a.designSystem, harbor.id);
  const n = (await call("GET", "/api/artifacts")).length;
  await assert.rejects(make("design", { designSystem: "nope" }), /no design system nope/);
  await assert.rejects(make("design", { designSystem: a.id }), /not a design system/);
  await assert.rejects(make("design-system", { designSystem: harbor.id }), /goes with a design, slides, a doc, a sheet, a dashboard, a whiteboard, an animation or a web page/);
  assert.equal((await call("GET", "/api/artifacts")).length, n, "nothing half made");
  assert.equal((await call("GET", "/api/trash")).length, 0);
});

test("a default: every new design and deck, not the rest, not what exists, and not where null was said", async () => {
  const before = await make("design");
  await assert.rejects(call("PUT", "/api/defaults", { designSystem: before.id }), /no design system/);
  await assert.rejects(call("PUT", "/api/defaults", {}), /designSystem is needed/);
  assert.deepEqual(await call("PUT", "/api/defaults", { designSystem: harbor.id }), { designSystem: { id: harbor.id, title: "Harbor" } });
  assert.equal((await make("design")).designSystem, harbor.id);
  assert.equal((await make("slides")).designSystem, harbor.id);
  assert.equal((await make("design", { designSystem: null })).designSystem, undefined);
  assert.equal((await make("doc")).designSystem, undefined);
  assert.equal((await call("GET", `/api/artifacts/${before.id}`)).designSystem, undefined);
  // what comes in from a file keeps its own look
  const deck = await (await fetch(`${S.url}/api/artifacts/import?file=a.pptx`, { method: "POST", body: fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx")) })).json();
  assert.equal(deck.designSystem, undefined);
});

test("the render names the one it uses, as it is called now; in the trash it is neither named nor the default, back it is both", async () => {
  const a = await make("design");
  assert.deepEqual((await call("GET", `/api/artifacts/${a.id}`)).uses, { id: harbor.id, title: "Harbor", url: `/a/${harbor.id}` });
  await call("PATCH", `/api/artifacts/${harbor.id}`, { title: "Harbor UI" });
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).uses.title, "Harbor UI");
  assert.equal((await call("GET", `/api/artifacts/${a.id}/system`)).title, "Harbor UI");
  const dash = await make("data");
  await call("POST", `/api/artifacts/${dash.id}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: { system: { name: "Harbor UI", designSystem: harbor.id } } }] });
  assert.equal((await call("GET", `/api/artifacts/${dash.id}`)).uses?.id, harbor.id);
  await call("DELETE", `/api/artifacts/${harbor.id}`);
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).uses, undefined);
  assert.deepEqual(await call("GET", "/api/defaults"), { designSystem: null });
  assert.equal((await make("design")).designSystem, undefined);
  await call("POST", `/api/trash/${(await call("GET", "/api/trash"))[0].trashId}/restore`);
  assert.equal((await call("GET", "/api/defaults")).designSystem.id, harbor.id);
});

test("for agents: create_artifact and set_default_design_system, openrender new --system and ds-default", async () => {
  const client = { call: (m, p, b) => call(m, p, b) };
  const T = makeTools({ client, link: (u) => `http://or.test${u}`, agent: () => "Codex" });
  const tool = async (name, args) => { const r = await T.call(name, args); return typeof r === "string" ? r : r.text ?? JSON.stringify(r); };
  assert.match(await tool("create_artifact", { type: "design" }), new RegExp(`"designSystem": "${harbor.id}"[\\s\\S]*the user's default for new ones[\\s\\S]*get_design_system ${harbor.id}`));
  assert.doesNotMatch(await tool("create_artifact", { type: "design", design_system: null }), /designSystem/);
  assert.match(await tool("set_default_design_system", {}), /use the design system "Harbor UI"/);
  assert.match(await tool("set_default_design_system", { system: null }), /no default design system/);
  assert.doesNotMatch(await tool("create_artifact", { type: "slides" }), /designSystem/);
  const run = (...a) => new Promise((done) => { const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...a], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } }); let out = ""; p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (out += d)); p.on("close", () => done(out)); });
  assert.match(await run("ds-default"), /^none/);
  assert.match(await run("ds-default", harbor.id), new RegExp(`^${harbor.id}\tHarbor UI`));
  const id = (await run("new", "design", "Plain", "--system", "none")).split("\n")[0];
  assert.equal((await call("GET", `/api/artifacts/${id}`)).designSystem, undefined);
  const id2 = (await run("new", "design", "Ours")).split("\n")[0];
  assert.equal((await call("GET", `/api/artifacts/${id2}`)).designSystem, harbor.id);
  assert.match(await run("ds-default", "none"), /^none/);
});
