// One data folder however OpenRender was installed (server.mjs dataFolders), the other folders with renders said, and an
// MCP server that never writes to another OpenRender that happens to answer on the usual port.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dataFolders, othersLine, start } from "../server.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "or-data-"));
// A data folder with n made-up renders in it.
function withRenders(dir, n) {
  for (let i = 0; i < n; i++) fs.mkdirSync(path.join(dir, "artifacts", `made${i}`), { recursive: true });
  return dir;
}

test("a new install keeps its renders in ~/.openrender/data, a clone and the plugin alike", () => {
  const home = tmp(), clone = tmp(), plugin = path.join(home, ".claude", "plugins", "cache", "openrender", "0.16.0");
  try {
    fs.mkdirSync(path.join(clone, "data"));            // a clone's data/ with only a lock in it holds nothing
    fs.writeFileSync(path.join(clone, "data", ".server.json"), "{}");
    for (const root of [clone, plugin]) {
      const f = dataFolders(root, { env: {}, home });
      assert.equal(f.dir, path.join(home, ".openrender", "data"));
      assert.equal(f.why, "home");
      assert.deepEqual(f.others, []);
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(clone, { recursive: true, force: true }); }
});

test("a clone whose data/ holds renders keeps using it, and the other folder with renders is named", () => {
  const home = tmp(), clone = tmp();
  try {
    withRenders(path.join(clone, "data"), 2);
    let f = dataFolders(clone, { env: {}, home });
    assert.equal(f.dir, path.join(clone, "data"));
    assert.equal(f.why, "clone");
    assert.deepEqual(f.others, [], "the home folder has nothing yet");
    withRenders(path.join(home, ".openrender", "data"), 3);
    f = dataFolders(clone, { env: {}, home });
    assert.equal(f.dir, path.join(clone, "data"), "nothing moves");
    assert.deepEqual(f.others, [{ dir: path.join(home, ".openrender", "data"), renders: 3 }]);
    // the plugin uses the home folder, and names the clone's? It can't know the clone: it names none.
    const plugin = path.join(home, ".claude", "plugins", "cache", "x");
    assert.equal(dataFolders(plugin, { env: {}, home }).dir, path.join(home, ".openrender", "data"));
    assert.equal(othersLine(f.others, home), "Renders are also kept in ~/.openrender/data (3 renders). To use that folder, start OpenRender with OPENRENDER_DATA set to it.");
  } finally { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(clone, { recursive: true, force: true }); }
});

test("a clone with only a trash keeps its data/ too, so what is in the trash can still come back", () => {
  const home = tmp(), clone = tmp();
  try {
    fs.mkdirSync(path.join(clone, "data", "trash", "x-1"), { recursive: true });
    assert.equal(dataFolders(clone, { env: {}, home }).dir, path.join(clone, "data"));
  } finally { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(clone, { recursive: true, force: true }); }
});

test("OPENRENDER_DATA decides, and nothing else is said; an Open Artifacts folder from before is kept", () => {
  const home = tmp(), clone = tmp();
  try {
    withRenders(path.join(clone, "data"), 1);
    const f = dataFolders(clone, { env: { OPENRENDER_DATA: path.join(home, "mine") }, home });
    assert.deepEqual(f, { dir: path.join(home, "mine"), why: "env", others: [] });
    withRenders(path.join(home, ".open-artifacts", "data"), 4);
    const fresh = tmp();
    assert.equal(dataFolders(fresh, { env: {}, home }).dir, path.join(home, ".open-artifacts", "data"));
    fs.mkdirSync(path.join(home, ".openrender"));
    const now = dataFolders(fresh, { env: {}, home });
    assert.equal(now.dir, path.join(home, ".openrender", "data"));
    assert.deepEqual(now.others, [{ dir: path.join(home, ".open-artifacts", "data"), renders: 4 }]);
    fs.rmSync(fresh, { recursive: true, force: true });
  } finally { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(clone, { recursive: true, force: true }); }
});

test("a server started on the default folder says where the other renders are, in its log and its /api/info", { skip: fs.existsSync(path.join(ROOT, "data", "artifacts")) && "this checkout keeps renders in data/" }, async () => {
  const home = tmp(), was = { HOME: process.env.HOME, OPENRENDER_DATA: process.env.OPENRENDER_DATA, OPENRENDER_BROWSER: process.env.OPENRENDER_BROWSER };
  process.env.HOME = home; delete process.env.OPENRENDER_DATA; process.env.OPENRENDER_BROWSER = "none";
  withRenders(path.join(home, ".open-artifacts", "data"), 2);
  fs.mkdirSync(path.join(home, ".openrender"));
  const lines = [];
  let s;
  try {
    s = await start({ port: 0, canvasesDir: path.join(home, "canvases"), watch: false, log: (l) => lines.push(l) });
    assert.equal(s.dataDir, path.join(home, ".openrender", "data"));
    assert.match(lines.join("\n"), /Renders are also kept in ~\/\.open-artifacts\/data \(2 renders\)/);
    const info = await (await fetch(s.url + "/api/info")).json();
    assert.deepEqual(info.data, { dir: "~/.openrender/data", others: [{ dir: "~/.open-artifacts/data", renders: 2 }] });
  } finally {
    await s?.close();
    for (const [k, v] of Object.entries(was)) if (v == null) delete process.env[k]; else process.env[k] = v;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// An MCP server on its own: list of answers by id.
function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_URL: "", OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none", ...env }, stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "", id = 0;
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  const call = async (name, args) => {
    const n = ++id;
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name, arguments: args } }) + "\n");
    for (const end = Date.now() + 25000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      const m = out.split("\n").slice(0, -1).map((l) => JSON.parse(l)).find((x) => x.id === n);
      if (m) return m.result;
    }
    throw new Error(`no answer\n${err}`);
  };
  const stop = () => { p.stdin.end(); return new Promise((r) => p.on("exit", r)); };
  return { call, stop, err: () => err };
}
const text = (r) => r.content.map((c) => c.text).join("\n");

test("the MCP server doesn't write to another OpenRender on the usual port while its own folder has renders: it uses its own and says which is which", async () => {
  const home = tmp(), theirs = path.join(home, "theirs"), mine = path.join(home, "mine");
  const old = await start({ port: 0, dataDir: mine, canvasesDir: path.join(home, "c2"), watch: false, log: () => {} });
  await fetch(old.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "Kept from before" }) });
  await old.close();
  const s = await start({ port: 0, dataDir: theirs, canvasesDir: path.join(home, "c1"), watch: false, log: () => {} });
  const m = mcp({ HOME: home, PORT: String(s.port), OPENRENDER_DATA: mine, OPENRENDER_CANVASES: path.join(home, "c2") });
  try {
    const r = await m.call("create_artifact", { type: "doc", title: "Made by the agent" });
    assert.equal(r.isError, false, text(r));
    assert.equal(s.store.list().length, 0, "nothing in the other server's folder");
    assert.equal(fs.readdirSync(path.join(mine, "artifacts")).length, 2, "made in the agent's own folder");
    assert.match(text(r), new RegExp(`For the user: The OpenRender at http://localhost:${s.port} keeps its renders in another data folder, not in ~/mine where this agent's are, so this agent uses the OpenRender at http://localhost:\\d+ instead; its links go there\\. To have one place, give this MCP server OPENRENDER_URL=http://localhost:${s.port}\\.`));
    assert.doesNotMatch(text(r), new RegExp(`localhost:${s.port}/a/`), "its link is to the agent's own server");
    const again = await m.call("list_artifacts", {});
    assert.doesNotMatch(text(again), /For the user/, "said once");
  } finally { await m.stop(); await s.close(); fs.rmSync(home, { recursive: true, force: true }); }
});

test("the MCP server uses the OpenRender on the usual port when it keeps the same folder, without a word", async () => {
  const home = tmp(), mine = path.join(home, "mine");
  const s = await start({ port: 0, dataDir: mine, canvasesDir: path.join(home, "c1"), watch: false, log: () => {} });
  const m = mcp({ HOME: home, PORT: String(s.port), OPENRENDER_DATA: mine, OPENRENDER_CANVASES: path.join(home, "c1") });
  try {
    const r = await m.call("create_artifact", { type: "doc", title: "Made by the agent" });
    assert.equal(r.isError, false, text(r));
    assert.equal(s.store.list().length, 1);
    assert.doesNotMatch(text(r), /For the user/);
    assert.match(text(r), new RegExp(`localhost:${s.port}/a/`));
  } finally { await m.stop(); await s.close(); fs.rmSync(home, { recursive: true, force: true }); }
});

test("the MCP server whose own folder holds nothing uses the OpenRender that runs, and says so: an agent never finds it empty", async () => {
  const home = tmp(), theirs = path.join(home, "theirs"), mine = path.join(home, "mine");
  const s = await start({ port: 0, dataDir: theirs, canvasesDir: path.join(home, "c1"), watch: false, log: () => {} });
  await fetch(s.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title: "The person's own" }) });
  const m = mcp({ HOME: home, PORT: String(s.port), OPENRENDER_DATA: mine, OPENRENDER_CANVASES: path.join(home, "c2") });
  try {
    const r = await m.call("list_artifacts", {});
    assert.equal(r.isError, false, text(r));
    assert.match(text(r), /The person's own/);
    assert.match(text(r), new RegExp(`For the user: This agent uses the OpenRender at http://localhost:${s.port}, which keeps its renders in another data folder; this MCP server's own folder, ~/mine, holds none\\.`));
    assert.equal(fs.existsSync(path.join(mine, "artifacts")), false, "nothing started over its own empty folder");
  } finally { await m.stop(); await s.close(); fs.rmSync(home, { recursive: true, force: true }); }
});
