// A whiteboard's edits are not lost: kept through a server that is away, hangs or breaks and through a reload, shown
// over what others write meanwhile, and taken off the screen only when the server says no (viewer/wb-sync.js). Against
// a real server that is stopped and started again, with a proxy in front that can hang, break or lose the answer.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createApp } from "../lib/http.mjs";
import { createBoardSync } from "../viewer/wb-sync.js";
import { ROOT, tempDirs } from "./helpers.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error(`waited too long for ${fn}`); await sleep(5); } }
function memoryStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const dirs = tempDirs();
let app = null, port = 0;
const net = { mode: "pass", seen: 0, onRead: null, onWrite: null };
async function up() {
  app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false });
  await new Promise((r, no) => { app.server.once("error", no); app.server.listen(port, "127.0.0.1", r); });
  port = app.server.address().port;
}
async function down() { const a = app; app = null; a.server.closeAllConnections?.(); await a.close(); }
const proxy = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const write = req.method === "POST";
  if (write) net.seen++;
  if (write && net.mode === "hang") return;
  if (write && net.mode === "broken") { res.writeHead(503); res.end("bad gateway"); return; }
  let r, text;
  try {
    r = await fetch(`http://127.0.0.1:${port}${req.url}`, { method: req.method, headers: { "content-type": "application/json", connection: "close" }, body: write ? Buffer.concat(chunks) : undefined });
    text = await r.text();
  } catch { res.destroy(); return; }
  if (write && net.mode === "lose the answer") return;
  if (write && net.onWrite) { const f = net.onWrite; net.onWrite = null; await f(); }
  if (!write && net.onRead) { const f = net.onRead; net.onRead = null; await f(); }
  res.writeHead(r.status, { "content-type": "application/json" });
  res.end(text);
});
await up();
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${proxy.address().port}`;
const pages = [];
after(async () => { for (const p of pages) p.sync.stop(); proxy.closeAllConnections(); proxy.close(); if (app) await down(); dirs.cleanup(); });

const direct = (method, path, body) => fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { "content-type": "application/json", connection: "close" }, body: body && JSON.stringify(body) }).then(async (r) => ({ status: r.status, json: await r.json() }));
const board = async (id) => (await direct("GET", `/api/artifacts/${id}/board`)).json.board;
const agent = (id, ...ops) => direct("POST", `/api/artifacts/${id}/board/ops`, { ops, as: "agent" }).then((r) => { assert.equal(r.status, 200, JSON.stringify(r.json)); return r.json; });
async function whiteboard(...ops) {
  const id = (await direct("POST", "/api/artifacts", { type: "whiteboard", title: "T" })).json.id;
  if (ops.length) await agent(id, ...ops);
  return id;
}

// A page on the board: what whiteboard.js makes of it, without the drawing.
let tabs = 0;
async function open(id, { storage = memoryStorage(), session = memoryStorage(), reads = null } = {}) {
  const S = { readOnly: false, pageId: "p1" }, toasts = [], states = [];
  const fetchTo = (u, o) => fetch(base + u, o);
  const page = { S, toasts, states, storage, session, drawn: 0, reads: 0 };
  page.sync = createBoardSync({
    S, id, client: `tab-${++tabs}`, session, toast: (m) => { toasts.push(m); return { remove() {} }; },
    changed: () => { page.drawn++; }, onState: (s) => states.push(s.state), retry: () => 20,
    read: async () => { page.reads++; const r = await fetchTo(`/api/artifacts/${id}/board`); if (!r.ok) throw new Error(String(r.status)); return r.json(); },
    queue: { url: `/api/artifacts/${id}/board/ops`, fetch: fetchTo, storage, wait: () => 20, timeout: () => 300 },
  });
  pages.push(page);
  await page.sync.start();
  page.saved = () => until(() => !page.sync.Q.size && !page.sync.stale);
  return page;
}
const sticky = (text = "", x = 0) => ({ kind: "sticky", page: "p1", x, y: 0, w: 180, h: 180, text });
const add = (id, text, x) => [{ op: "item.add", id, item: sticky(text, x) }];
const set = (id, s) => [{ op: "item.update", id, set: s }];
async function agrees(page, id) { await page.saved(); const b = await board(id); assert.deepEqual({ ...page.S.data.items }, b.items); assert.deepEqual(page.S.data.order, b.order); assert.deepEqual(page.S.server, page.S.data); return b; }

test("a sticky made and written while the server is away stays on the board, can be undone, and is saved when it is back", async () => {
  net.mode = "pass";
  const id = await whiteboard();
  const p = await open(id);
  await down();
  p.sync.commit(add("s1", ""), { label: "New sticky" });
  p.sync.commit(set("s1", { text: "offline" }), { label: "Edit text" });
  p.sync.commit(add("s2", "two"), {});
  await until(() => p.sync.Q.state.state === "waiting");
  assert.equal(p.S.data.items.s1.text, "offline");
  assert.equal(p.S.undo.length, 3);
  p.sync.undo();
  assert.equal(p.S.data.items.s2, undefined);
  await up();
  const b = await agrees(p, id);
  assert.deepEqual(Object.keys(b.items), ["s1"]);
  assert.equal(b.items.s1.text, "offline");
  assert.equal(p.states.at(-1), "idle");
  // The server counts from the start again: what others write from here on is still taken in.
  await agent(id, ...add("a1", "agent"));
  await p.sync.reread();
  assert.equal(p.S.data.items.a1.text, "agent");
  assert.ok(p.reads <= 12, `${p.reads} reads`);
});

for (const mode of ["hang", "broken", "lose the answer"]) test(`a server that seems to ${mode}: the edit stays, goes out again and lands once`, async () => {
  net.mode = "pass";
  const id = await whiteboard();
  const p = await open(id);
  net.mode = mode; net.seen = 0;
  p.sync.commit(add("s1", "hi"));
  await until(() => net.seen >= 2);
  assert.equal(p.S.data.items.s1.text, "hi");
  assert.equal(p.S.pending.length, 1);
  // Someone else writes meanwhile: their item shows, ours stays on top.
  await agent(id, ...add("a1", "agent", 500));
  await p.sync.reread();
  assert.deepEqual([p.S.data.items.s1?.text, p.S.data.items.a1?.text], ["hi", "agent"]);
  net.mode = "pass";
  await agrees(p, id);
  assert.deepEqual(p.toasts, []);
});

test("an answer that was lost, and the agent wrote on the same sticky after it: the page ends with what the server has", async () => {
  net.mode = "pass";
  const id = await whiteboard(...add("s1", "first"));
  const p = await open(id);
  net.mode = "lose the answer"; net.seen = 0;
  p.sync.commit(set("s1", { text: "mine" }));
  await until(async () => (await board(id)).items.s1.text === "mine");
  await agent(id, ...set("s1", { text: "agent" }));
  net.mode = "pass";
  assert.equal((await agrees(p, id)).items.s1.text, "agent");
});

test("the agent writes between the page's read and its edit: both are on the page, without an event for it", async () => {
  net.mode = "pass";
  const id = await whiteboard();
  const p = await open(id);
  await agent(id, ...add("a1", "agent", 500));
  p.sync.commit(add("s1", "mine"));
  assert.deepEqual(Object.keys((await agrees(p, id)).items).sort(), ["a1", "s1"]);
});

test("a read overtaken by an edit's answer doesn't take the edit off the page", async () => {
  net.mode = "pass";
  const id = await whiteboard();
  const p = await open(id);
  let seen = null;
  net.onRead = async () => { p.sync.commit(add("s1", "mine")); await until(() => !p.sync.Q.size); seen = p.drawn; };
  await p.sync.reread();
  assert.ok(seen != null);
  assert.equal(p.S.data.items.s1.text, "mine");
  await agrees(p, id);
});

test("a read that has an edit in it before the edit's answer is here: a column added is on the page once, also when an earlier visit left it", async () => {
  net.mode = "pass";
  const grid = (rows) => [{ op: "item.add", id: "t1", item: { kind: "table", page: "p1", x: 0, y: 0, w: 360, h: 72, rows } }];
  const id = await whiteboard(...grid([["a", "b"], ["c", "d"]])), storage = memoryStorage();
  const p = await open(id, { storage });
  const column = () => [{ op: "col.add", id: "t1", at: 0, was: { rows: p.S.data.items.t1.rows } }];
  net.onWrite = async () => { await p.sync.reread(); };
  p.sync.commit(column(), {});
  await agrees(p, id);
  assert.deepEqual(p.S.data.items.t1.rows, [["", "a", "b"], ["", "c", "d"]]);

  net.mode = "lose the answer";
  p.sync.commit(column(), {});
  await until(async () => (await board(id)).items.t1.rows[0].length === 4);
  p.sync.Q.leave(); p.sync.stop();
  net.mode = "broken";
  const q = await open(id, { storage });
  net.mode = "pass";
  await agrees(q, id);
  assert.deepEqual(q.S.data.items.t1.rows, [["", "", "a", "b"], ["", "", "c", "d"]]);
});

test("Undo of something an agent changed in the same moment, before the page has seen it: what stays is said once; an Undo that works says nothing", async () => {
  net.mode = "pass";
  const id = await whiteboard({ op: "item.add", id: "t1", item: { kind: "table", page: "p1", x: 0, y: 0, w: 360, h: 72, rows: [["a", "b"], ["c", "d"]] } });
  const p = await open(id), column = [{ op: "col.add", id: "t1", at: 0, was: { rows: [["a", "b"], ["c", "d"]] } }];
  p.sync.commit(column, {});
  await agrees(p, id);
  await agent(id, { op: "row.add", id: "t1", at: 2, cells: ["", "rye"] });
  p.sync.undo();
  await agrees(p, id);
  assert.deepEqual(p.S.data.items.t1.rows, [["", "a", "b"], ["", "c", "d"], ["", "rye", ""]]);
  assert.deepEqual(p.toasts, ["What was changed since stays as it is"]);

  p.sync.commit(add("s1", "mine"), {});
  await agrees(p, id);
  await agent(id, ...set("t1", { x: 40 }));
  p.sync.undo();
  assert.equal((await agrees(p, id)).items.s1, undefined);
  p.sync.redo();
  assert.equal((await agrees(p, id)).items.s1.text, "mine");
  // gone already: nothing was left to take back
  await agent(id, { op: "item.remove", id: "s1" });
  p.sync.undo();
  await agrees(p, id);
  assert.equal(p.toasts.length, 1);
});

test("a read that fails is tried again until it works", async () => {
  net.mode = "pass";
  const id = await whiteboard();
  const p = await open(id);
  await agent(id, ...add("a1", "agent"));
  await down();
  assert.equal(await p.sync.reread(), false);
  await up();
  await until(() => p.S.data.items.a1);
});

test("an edit the server refuses goes off the board and off undo; the others stay", async () => {
  net.mode = "pass";
  const id = await whiteboard(...add("x", "theirs"));
  const p = await open(id);
  await agent(id, { op: "item.remove", id: "x" });
  p.sync.commit(set("x", { text: "mine" }), { label: "Edit text" });
  p.sync.commit(add("s1", "mine too"), { label: "New sticky" });
  await agrees(p, id);
  assert.deepEqual(Object.keys(p.S.data.items), ["s1"]);
  assert.deepEqual(p.toasts, ['Not saved: no item "x"']);
  assert.deepEqual(p.S.undo.map((e) => e.label), ["New sticky"]);
});

test("the page closed with edits waiting: the next visit saves them, and undo still works over what the agent did", async () => {
  net.mode = "pass";
  const id = await whiteboard(...add("x", "x"));
  const p = await open(id);
  p.sync.commit(set("x", { x: 50 }), { label: "Move" });
  await p.saved();
  net.mode = "broken";
  p.sync.commit(add("s1", "mine"), { label: "New sticky" });
  await until(() => p.sync.Q.state.state === "waiting");
  // What it sends on its way out has to meet the broken line too, however slow this computer is.
  const sent = net.seen;
  p.sync.Q.leave(); p.sync.saveHistory(); p.sync.stop();
  await until(() => net.seen > sent);
  await agent(id, ...set("x", { text: "agent" }));
  net.mode = "pass";
  const q = await open(id, p);
  assert.equal(q.S.data.items.s1.text, "mine");
  assert.deepEqual(q.toasts, ["Saved what was left from your last visit"]);
  q.sync.undo(); q.sync.undo();
  const b = await agrees(q, id);
  assert.deepEqual([Object.keys(b.items), b.items.x.x, b.items.x.text], [["x"], 0, "agent"]);
  q.sync.redo();
  assert.equal((await agrees(q, id)).items.x.x, 50);
  assert.equal(p.storage.length, 0, "nothing left behind");
});

test("what an earlier visit left still can't be sent: it shows on top of the board read, and goes out later", async () => {
  net.mode = "broken";
  const id = await whiteboard(...add("x", "x"));
  const p = await open(id);
  p.sync.commit(set("x", { text: "mine" }));
  await until(() => p.sync.Q.state.state === "waiting");
  p.sync.Q.leave(); p.sync.stop();
  const q = await open(id, p);
  assert.equal(q.S.data.items.x.text, "mine");
  assert.equal((await board(id)).items.x.text, "x");
  net.mode = "pass";
  assert.equal((await agrees(q, id)).items.x.text, "mine");
});

test("an edit that changes nothing is no step to undo", async () => {
  net.mode = "pass";
  const id = await whiteboard(...add("x", "x"));
  const p = await open(id);
  assert.ok(p.sync.commit(set("x", { text: "x" })));
  assert.equal(p.S.undo.length, 0);
});

test("many edits with the agent writing all along: the page and the server end the same", async () => {
  net.mode = "pass";
  const id = await whiteboard(...add("x", "x"));
  const p = await open(id);
  for (let i = 0; i < 40; i++) {
    p.sync.commit(i % 3 ? set("x", { x: i }) : add(`m${i}`, `mine ${i}`, i * 200));
    if (i % 4 === 0) await agent(id, ...(i % 8 ? set("x", { text: `agent ${i}` }) : add(`g${i}`, "agent", i * 200)));
    if (i % 5 === 0) p.sync.reread();
    if (i % 7 === 0) p.sync.undo();
    if (i === 20) { net.mode = "lose the answer"; setTimeout(() => { net.mode = "pass"; }, 400); }
  }
  await agrees(p, id);
  assert.deepEqual(p.toasts, []);
});
