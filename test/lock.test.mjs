// One server per data folder: the lock file start() keeps in <data>/.server.json, and the MCP server using the
// server a lock names instead of starting a second one over the same folder.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { tempDirs, ROOT } from "./helpers.mjs";
import { start, readLock, lockPath, processAlive } from "../server.mjs";

const quiet = { watch: false, log: () => {} };

test("start() takes the data folder's lock, says where it runs, and lets go on close", async () => {
  const dirs = tempDirs();
  try {
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    const l = readLock(dirs.dataDir);
    assert.equal(l.pid, process.pid);
    assert.equal(l.port, s.port);
    assert.equal(l.url, s.url);
    assert.ok(Date.parse(l.started));
    await s.close();
    assert.equal(fs.existsSync(lockPath(dirs.dataDir)), false);
    // Started again after a close: fine.
    const t = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    await t.close();
  } finally { dirs.cleanup(); }
});

test("a second server for the same data folder is refused and names the running one", async () => {
  const dirs = tempDirs();
  try {
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    try {
      await assert.rejects(start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet }), (e) => {
        assert.equal(e.code, "EOWNED");
        assert.equal(e.url, s.url);
        assert.equal(e.pid, process.pid);
        assert.match(e.message, new RegExp(`already runs for this data folder at ${s.url.replace(/\./g, "\\.")}`));
        return true;
      });
      // The refused one left the lock as it was.
      assert.equal(readLock(dirs.dataDir).url, s.url);
    } finally { await s.close(); }
  } finally { dirs.cleanup(); }
});

test("a lock left by a process that is gone is taken over", async () => {
  const dirs = tempDirs();
  try {
    // A pid that is surely not running: a child that has exited.
    const child = spawn(process.execPath, ["-e", ""]);
    const dead = await new Promise((r) => child.on("exit", () => r(child.pid)));
    assert.equal(processAlive(dead), false);
    fs.mkdirSync(dirs.dataDir, { recursive: true });
    fs.writeFileSync(lockPath(dirs.dataDir), JSON.stringify({ pid: dead, port: 1, url: "http://127.0.0.1:1", started: "2026-01-01T00:00:00Z" }));
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    assert.equal(readLock(dirs.dataDir).pid, process.pid);
    await s.close();
  } finally { dirs.cleanup(); }
});

test("servers that start at the same moment on one folder: one gets it, whatever lock a dead one left", async () => {
  const d = tempDirs();
  const run = `import { start } from ${JSON.stringify(new URL("../server.mjs", import.meta.url).href)};
    process.stdin.once("data", async () => { try { await start({ port: 0, watch: false, log() {}, dataDir: ${JSON.stringify(d.dataDir)}, canvasesDir: ${JSON.stringify(d.canvasesDir)} }); console.log("up"); } catch (e) { console.log(e.code || e.message); } });
    console.log("ready");`;
  try {
    for (const left of [null, JSON.stringify({ pid: 999999999 }), ""]) {
      fs.rmSync(lockPath(d.dataDir), { force: true });
      if (left != null) { fs.mkdirSync(d.dataDir, { recursive: true }); fs.writeFileSync(lockPath(d.dataDir), left); }
      const ps = Array.from({ length: 5 }, () => spawn(process.execPath, ["--input-type=module", "-e", run], { env: { ...process.env, OPENRENDER_BROWSER: "none" } }));
      const said = (p) => new Promise((done) => p.stdout.once("data", (x) => done(String(x).trim())));
      try {
        await Promise.all(ps.map(said));
        const all = Promise.all(ps.map(said));
        for (const p of ps) p.stdin.write("go");
        assert.deepEqual((await all).sort(), ["EOWNED", "EOWNED", "EOWNED", "EOWNED", "up"], `left: ${left}`);
      } finally { await Promise.all(ps.map((p) => new Promise((done) => { p.once("exit", done); p.kill("SIGKILL"); }))); }
    }
  } finally { d.cleanup(); }
});

test("node server.mjs refuses a data folder another server holds, and says where", async () => {
  const dirs = tempDirs();
  try {
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    try {
      const p = spawn(process.execPath, [path.join(ROOT, "server.mjs"), "0"], { env: { ...process.env, OPENRENDER_DATA: dirs.dataDir, OPENRENDER_CANVASES: dirs.canvasesDir, OPENRENDER_BROWSER: "none" } });
      let err = "";
      p.stderr.on("data", (d) => (err += d));
      const code = await new Promise((r) => p.on("exit", r));
      assert.equal(code, 1);
      assert.match(err, new RegExp(`already runs for this data folder at ${s.url.replace(/\./g, "\\.")}`));
    } finally { await s.close(); }
  } finally { dirs.cleanup(); }
});

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

test("the MCP server uses the server the data folder's lock names, rather than start a second one", async () => {
  const dirs = tempDirs();
  try {
    const s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    try {
      const dead = await freePort();
      const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
        env: { ...process.env, OPENRENDER_URL: `http://127.0.0.1:${dead}`, OPENRENDER_DATA: dirs.dataDir, OPENRENDER_CANVASES: dirs.canvasesDir, OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none" },
        stdio: ["pipe", "pipe", "pipe"],
      });
      let out = "", err = "";
      p.stdout.on("data", (d) => (out += d));
      p.stderr.on("data", (d) => (err += d));
      p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_artifact", arguments: { type: "design", title: "Via the lock" } } }) + "\n");
      const deadline = Date.now() + 15000;
      while (!out.includes("\n") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
      p.stdin.end();
      await new Promise((r) => p.on("exit", r));
      const msg = JSON.parse(out.split("\n")[0]);
      assert.equal(msg.result.isError, false, msg.result.content[0].text + "\n" + err);
      const made = JSON.parse(msg.result.content[0].text);
      // Made on the running server (it lists it), and its link names that server's port.
      const list = await (await fetch(s.url + "/api/artifacts")).json();
      assert.ok(list.some((a) => a.id === made.id));
      assert.equal(made.url, `http://localhost:${s.port}/a/${made.id}`);
      assert.doesNotMatch(err, /OpenRender on /);      // it never started one of its own
      assert.equal(readLock(dirs.dataDir).url, s.url);
    } finally { await s.close(); }
  } finally { dirs.cleanup(); }
});

test("the MCP server waits for a slow server rather than start a second one", async () => {
  const dirs = tempDirs();
  const http = await import("node:http");
  const slow = http.createServer((req, res) => setTimeout(() => { res.writeHead(200, { "content-type": "application/json" }); res.end("[]"); }, 2600));
  await new Promise((r) => slow.listen(0, "127.0.0.1", r));
  try {
    const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
      env: { ...process.env, OPENRENDER_URL: `http://127.0.0.1:${slow.address().port}`, OPENRENDER_DATA: dirs.dataDir, OPENRENDER_CANVASES: dirs.canvasesDir, OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none" },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_artifacts", arguments: {} } }) + "\n");
    const deadline = Date.now() + 20000;
    while (!out.includes("\n") && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
    p.stdin.end();
    await new Promise((r) => p.on("exit", r));
    const msg = JSON.parse(out.split("\n")[0]);
    assert.equal(msg.result.isError, false, msg.result.content[0].text + "\n" + err);
    assert.equal(msg.result.content[0].text, "No artifacts yet: create_artifact makes one.");
    assert.doesNotMatch(err, /OpenRender on /);
    assert.equal(fs.existsSync(lockPath(dirs.dataDir)), false);
  } finally { slow.closeAllConnections?.(); slow.close(); dirs.cleanup(); }
});

// An agent told which server to use (OPENRENDER_URL) and not which folder went on to whatever OpenRender kept this
// computer's usual folder, or started one there, when its own was down: its work landed in another place, unsaid (25 Dec 2026).
test("the named server is down: said so, nothing goes to another OpenRender, and it goes on once that one is up", async () => {
  const mine = tempDirs(), home = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-home-")), usual = path.join(home, ".openrender", "data");
  fs.mkdirSync(usual, { recursive: true });
  const port = await freePort(), other = await start({ port: 0, dataDir: usual, canvasesDir: path.join(home, "canvases"), ...quiet });
  const env = { ...process.env, HOME: home, OPENRENDER_URL: `http://127.0.0.1:${port}`, OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none" };
  delete env.OPENRENDER_DATA; delete env.OPENRENDER_CANVASES; delete env.PORT;
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "", err = "", id = 0, s = null;
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  const call = async (name, args) => {
    const n = ++id;
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name, arguments: args } }) + "\n");
    for (const end = Date.now() + 25000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) { const m = out.split("\n").slice(0, -1).map((l) => JSON.parse(l)).find((x) => x.id === n); if (m) return m.result; }
    throw new Error(`no answer\n${err}`);
  };
  try {
    for (let i = 0; i < 2; i++) {
      const no = await call("create_artifact", { type: "doc", title: "Whose is this" });
      assert.equal(no.isError, true, no.content[0].text);
      assert.match(no.content[0].text, new RegExp(`does not answer at http://127\\.0\\.0\\.1:${port}.*OPENRENDER_URL.*Nothing was written`));
      if (!i) { await other.close(); assert.equal(fs.existsSync(path.join(usual, "artifacts")) && fs.readdirSync(path.join(usual, "artifacts")).length > 0, false); }
    }
    s = await start({ port, dataDir: mine.dataDir, canvasesDir: mine.canvasesDir, ...quiet });
    const yes = await call("create_artifact", { type: "doc", title: "Mine" });
    assert.equal(yes.isError, false, yes.content[0].text);
    assert.deepEqual(s.store.list().map((a) => a.title).filter((t) => t !== "Demo canvas"), ["Mine"]);
  } finally { p.stdin.end(); await new Promise((r) => p.on("exit", r)); await s?.close(); await other.close().catch(() => {}); mine.cleanup(); fs.rmSync(home, { recursive: true, force: true }); }
});

// busy: the agent has not seen yet that the server went when it is asked to write, as on a Mac with too much to do.
for (const busy of [false, true]) test(`the MCP server waits for a server that is started again, rather than take its port over another data folder${busy ? ", also when its write comes before it saw the server go" : ""}`, { skip: busy && process.platform === "win32" }, async () => {
  const dirs = tempDirs(), other = tempDirs();
  let s = await start({ port: 0, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
  const port = s.port;
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_URL: s.url, OPENRENDER_DATA: other.dataDir, OPENRENDER_CANVASES: other.canvasesDir, OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none" }, stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "", err = "", id = 0;
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (err += d));
  const call = (name, args) => { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) + "\n"); return id; };
  const answer = async (n) => {
    for (const end = Date.now() + 25000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
      const m = out.split("\n").slice(0, -1).map((l) => JSON.parse(l)).find((x) => x.id === n);
      if (m) return m.result;
    }
    throw new Error(`no answer\n${err}`);
  };
  try {
    assert.equal((await answer(call("list_artifacts", {}))).isError, false);
    if (busy) p.kill("SIGSTOP");
    const ask = () => [call("create_artifact", { type: "doc", title: "While it was away" }), call("list_artifacts", {})];
    let two = busy && ask();
    await s.close();
    s = null;
    if (busy) p.kill("SIGCONT"); else two = ask();
    await new Promise((r) => setTimeout(r, 1200));
    s = await start({ port, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...quiet });
    for (const n of two) { const r = await answer(n); assert.equal(r.isError, false, r.content[0].text); }
    assert.equal(s.store.list().filter((a) => a.title === "While it was away").length, 1, "made once, on the server that came back");
    assert.doesNotMatch(err, /OpenRender on /);
    assert.equal(fs.existsSync(path.join(other.dataDir, "artifacts")), false, "nothing was started over the other folder");
  } finally { p.stdin.end(); await new Promise((r) => p.on("exit", r)); await s?.close(); dirs.cleanup(); other.cleanup(); }
});

test("with an access token, another computer is asked over https", async () => {
  const asked = [], web = http.createServer((req, res) => { asked.push(req.headers.authorization); res.setHeader("content-type", "application/json"); res.end("[]"); });
  await new Promise((r) => web.listen(0, "0.0.0.0", r));
  const dirs = tempDirs();
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_URL: `http://0.0.0.0:${web.address().port}`, OPENRENDER_ACCESS_TOKEN: "a-long-enough-token-0123456789", OPENRENDER_DATA: dirs.dataDir, OPENRENDER_CANVASES: dirs.canvasesDir, OPENRENDER_PUBLIC_URL: "", OPENRENDER_BROWSER: "none" }, stdio: ["pipe", "pipe", "ignore"],
  });
  try {
    const said = new Promise((r) => { let s = ""; p.stdout.on("data", (d) => { s += d; if (s.includes("\n")) r(s); }); });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_artifacts", arguments: {} } }) + "\n");
    assert.match(await said, /goes with an https address/);
    assert.deepEqual(asked, []);
  } finally { p.stdin.end(); p.kill(); web.closeAllConnections(); web.close(); dirs.cleanup(); }
});
