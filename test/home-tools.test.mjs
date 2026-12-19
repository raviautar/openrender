// Search, folders and the archive as an agent drives them: the MCP tools and the CLI.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false });
  const client = { async call(method, p, body, { raw } = {}) {
    const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error((await r.json()).error);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  } };
  T = makeTools({ client, link: (p) => `http://or.test${p}` });
});
after(async () => { await S.stop(); });
const tool = async (name, args = {}) => { const t = await T.call(name, args); try { return JSON.parse(t); } catch { return t; } };
const cli = (...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err }));
});

test("MCP: search, folders, archive and pin", async () => {
  const a = await tool("create_artifact", { type: "doc", title: "Trip" });
  await tool("write_doc", { id: a.id, markdown: "We meet at the lighthouse at nine." });
  const r = await tool("search_artifacts", { query: "LIGHTHOUSE", type: ["doc", "deck"] });
  assert.equal(r.total, 1);
  assert.equal(r.results[0].hits[0].text, "We meet at the **lighthouse** at nine.");
  assert.equal(r.results[0].hits[0].url, `http://or.test/a/${a.id}?find=lighthouse#tab=t1`);
  assert.deepEqual((await tool("search_artifacts", { query: "trip" })).results.map((x) => [x.titleMatches, x.hits]), [[true, []]], "a match in the title only is said");
  assert.match(await tool("search_artifacts", { query: "zzzz" }), /Nothing holds/);
  await assert.rejects(tool("search_artifacts", { query: " " }), /query is needed/);

  const f = await tool("edit_folder", { action: "create", name: "Travel" });
  const sub = await tool("edit_folder", { action: "create", name: "2027", parent: "Travel" });
  assert.equal(sub.parent, f.id);
  const o = await tool("organize_artifact", { id: a.id, folder: "travel", pinned: true, archived: true });
  assert.deepEqual([o.folder.name, o.archived, o.pinned], ["Travel", true, true]);
  const listed = (await tool("list_artifacts")).find((x) => x.id === a.id);
  assert.deepEqual([listed.folder, listed.archived], [f.id, true]);
  assert.equal((await tool("organize_artifact", { id: a.id, archived: false })).folder.name, "Travel");
  assert.equal((await tool("edit_folder", { action: "update", folder: "2027", parent: null })).parent, null);
  assert.match(await tool("edit_folder", { action: "delete", folder: "Travel" }), /Nothing in it was deleted: 1 artifact and 0 folders moved out of it/);
  assert.ok((await tool("list_artifacts")).some((x) => x.id === a.id));
  await assert.rejects(tool("organize_artifact", { id: a.id }), /give (title, )?folder/);
});

test("CLI: search, folders, move and archive", async () => {
  const id = (await cli("new", "doc", "Shopping")).out.split("\n")[0];
  await tool("write_doc", { id, markdown: "Buy ten kiwis" });
  const r = await cli("search", "ten", "kiwis", "--type", "doc");
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`${id}\\tdoc\\tShopping\\n    Buy \\*\\*ten kiwis\\*\\*\\n      http://localhost:\\d+/a/${id}\\?find=ten%20kiwis#tab=t1`));
  assert.match((await cli("search", "nothere")).out, /nothing found/);
  assert.equal((await cli("folder", "new", "Home", "stuff")).code, 0);
  assert.equal((await cli("folder", "new", "Food", "--in", "Home stuff")).code, 0);
  assert.match((await cli("move", id, "Food")).out, /in Food/);
  assert.match((await cli("folders")).out, /\t1\tHome stuff \/ Food/);
  assert.match((await cli("archive", id)).out, /archived/);
  assert.match((await cli("search", "kiwis")).out, /\(archived\)/);
  assert.match((await cli("unarchive", id)).out, /back on the home page/);
  assert.match((await cli("folder", "rm", "Food")).out, /kept \(1 render\)/);
  assert.match((await cli("move", id, "-")).out, /in no folder/);
  assert.equal((await cli("move", id, "Nope")).code, 1);
});
