// The MCP server over stdio: the handshake, the tool list, and a design built with the tools, against a
// running server (the page sees each change) and with none running (it starts its own).

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, collectEvents, ROOT } from "./helpers.mjs";
import { boardHtml } from "../mcp/tools.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", next = 1, stderr = "";
  const waiting = new Map();
  const lines = [];
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      lines.push(line);
      const msg = JSON.parse(line);          // stdout carries JSON-RPC and nothing else
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  p.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => p.on("exit", r));
  return {
    lines, exited, get stderr() { return stderr; },
    notify(method, params) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, ...(params ? { params } : {}) }) + "\n"); },
    request(method, params) {
      const id = next++;
      return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`no answer to ${method}; stderr: ${stderr}`)), 8000);
        waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
        p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
      });
    },
    async tool(name, args) {
      const m = await this.request("tools/call", { name, arguments: args });
      assert.ok(m.result, JSON.stringify(m));
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    end() { p.stdin.end(); return exited; },
    kill() { p.kill(); return exited; },
  };
}

async function handshake(c) {
  const init = await c.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  c.notify("notifications/initialized");
  return init;
}

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

let S, C;
before(async () => {
  S = await startServer();
  C = mcp({ OPENRENDER_URL: S.url });
});
after(async () => {
  await C.end();
  await S.stop();
});

test("initialize, ping, tools/list", async () => {
  const init = await handshake(C);
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.deepEqual(init.result.capabilities, { tools: {} });
  assert.equal(init.result.serverInfo.name, "openrender");
  assert.ok(init.result.instructions.length > 20);

  assert.deepEqual((await C.request("ping")).result, {});

  const { tools } = (await C.request("tools/list")).result;
  const names = tools.map((t) => t.name);
  for (const n of ["list_artifacts", "create_artifact", "get_artifact", "organize_artifact", "duplicate_artifact", "delete_artifact",
    "open_url", "read_file", "write_file", "get_canvas", "design_ops", "add_page", "rename_page", "remove_page",
    "list_comments", "reply_to_comment",
    "get_whiteboard", "add_items", "update_items", "remove_items", "whiteboard_ops", "get_tweaks", "set_tweaks"]) assert.ok(names.includes(n), n);
  assert.ok(!names.includes("wait_for_comments"), "comments are read when asked, not waited for");
  for (const t of tools) {
    assert.ok(t.description.length > 20, t.name);
    assert.equal(t.inputSchema.type, "object", t.name);
  }

  assert.equal((await C.request("no/such/method")).error.code, -32601);
  assert.equal((await C.request("tools/call", { name: "nope", arguments: {} })).error.code, -32602);
});

test("a design built with the tools, live on the open page", async () => {
  const made = await C.ok("create_artifact", { type: "design", title: "Sign-up flow" });
  const port = new URL(S.url).port;
  assert.equal(made.url, `http://localhost:${port}/a/${made.id}`);
  const id = made.id;

  // The browser's view: the event stream of the server the MCP server talks to.
  await new Promise((r) => setTimeout(r, 300));
  const sub = await collectEvents(S.url, (ev) => ev.some((e) => e.id === id && e.path === "project/Welcome.dc.html")
    && ev.some((e) => e.id === id && e.path === "project/canvas.json"), 4000);
  await new Promise((r) => setTimeout(r, 100));

  const b1 = await C.ok("add_board", { id, name: "Welcome", w: 390, h: 844, interactive: true,
    html: '<div style="padding:24px"><h1>Welcome</h1><a href="Details.dc.html">Next</a></div>' });
  assert.equal(b1.board, "Welcome.dc.html");
  assert.deepEqual([b1.x, b1.y, b1.page, b1.is_interactive], [0, 0, "p1", true]);
  assert.equal(b1.url, `http://localhost:${port}/a/${id}#artboard-Welcome.dc.html`);
  const events = await sub.events;
  assert.ok(events.some((e) => e.type === "changed" && e.id === id && e.path === "project/canvas.json"), "the page hears about the canvas");

  // Left out x and y: 80 px right of the last board.
  const b2 = await C.ok("add_board", { id, name: "Details.dc.html", w: 390, h: 844, title: "Details", html: "<p>Details</p>" });
  assert.deepEqual([b2.x, b2.y], [470, 0]);
  const b3 = await C.ok("add_board", { id, name: "Web", x: 0, y: 1200, w: 1440, h: 900, html: "<main>Web</main>" });
  const b4 = await C.ok("add_board", { id, name: "Web-2", w: 1280, h: 800, html: "<main>Web 2</main>" });
  assert.deepEqual([b3.x, b4.x, b4.y], [0, 1520, 1200]);

  const file = fs.readFileSync(path.join(S.dataDir, "artifacts", id, "project", "Welcome.dc.html"), "utf8");
  assert.match(file, /<script src="\.\/support\.js"><\/script>/);
  assert.match(file, /<x-dc>[\s\S]*<helmet>[\s\S]*<h1>Welcome<\/h1>[\s\S]*<\/x-dc>/);
  assert.match(file, /"\$preview":\{"width":390,"height":844\}/);
  assert.match(file, /class Component extends DCLogic/);

  // Notes of every kind, a page, changes and removals.
  const sticky = await C.ok("add_note", { id, kind: "sticky", x: 0, y: 900, text: "• one\n• two", fill: "blue" });
  const title = await C.ok("add_note", { id, kind: "title", x: 0, y: -140, text: "Sign-up" });
  const arrow = await C.ok("add_note", { id, kind: "arrow", x: 400, y: 400, x2: 460, y2: 400, width: 3 });
  const rect = await C.ok("add_note", { id, kind: "rect", x: 0, y: 2200, w: 200, h: 100, fill: "teal" });
  await C.ok("add_note", { id, kind: "oval", x: 300, y: 2200, w: 100, h: 100 });
  await C.ok("add_note", { id, kind: "line", x: 0, y: 2400, x2: 200, y2: 2400 });
  await C.ok("add_note", { id, kind: "pen", x: 0, y: 2500, d: "M0 0 L50 20" });
  assert.equal((await C.tool("add_note", { id, kind: "sticky", x: 0, y: 0 })).isError, true, "a sticky needs text");
  assert.equal((await C.tool("add_note", { id, kind: "sticky", x: 0, y: 0, text: "x", fill: "mauve" })).isError, true);
  assert.equal((await C.tool("add_note", { id, kind: "star", x: 0, y: 0 })).isError, true);

  const page = await C.ok("add_page", { id, name: "Settings" });
  assert.match(page.page, /^pg[1-9A-Za-z]{6}$/);
  const onP2 = await C.ok("add_board", { id, name: "Settings", page: page.page, w: 390, h: 844, html: "<p>Settings</p>" });
  assert.deepEqual([onP2.x, onP2.y, onP2.page], [0, 0, page.page]);
  assert.equal((await C.tool("add_board", { id, name: "X", page: "p9", w: 1, h: 1, html: "x" })).isError, true);
  assert.equal((await C.tool("add_board", { id, name: "Welcome", w: 390, h: 844, html: "x" })).isError, true, "no clobbering");
  assert.equal((await C.tool("add_board", { id, name: "../evil", w: 390, h: 844, html: "x" })).isError, true);

  await C.ok("update_board", { id, name: "Details", x: 500, title: "More details", html: "<p>Changed</p>" });
  await C.ok("update_note", { id, note: sticky.note, text: "Changed", fill: "pink" });
  await C.ok("remove_note", { id, note: arrow.note });
  assert.match(await C.ok("remove_board", { id, name: "Web-2" }), /Removed Web-2\.dc\.html/);

  const c = await C.ok("get_canvas", { id });
  assert.deepEqual(c.pages.map((p) => p.name), ["Page 1", "Settings"]);
  assert.deepEqual(Object.keys(c.boards).sort(), ["Details.dc.html", "Settings.dc.html", "Web.dc.html", "Welcome.dc.html"]);
  assert.deepEqual(c.order, ["Welcome.dc.html", "Details.dc.html", "Web.dc.html", "Settings.dc.html"]);
  assert.equal(c.boards["Details.dc.html"].x, 500);
  assert.equal(c.boards["Details.dc.html"].title, "More details");
  assert.deepEqual(c.notes[sticky.note], { page: "p1", x: 0, y: 900, text: "Changed", fill: "pink", w: 240, size: 16 });
  assert.equal(c.notes[title.note].kind, "title1");
  assert.equal(c.notes[rect.note].fill, "teal");
  assert.ok(!c.notes[arrow.note] && !c.noteOrder.includes(arrow.note));
  assert.equal(c.noteOrder.length, 6);
  assert.ok(!fs.existsSync(path.join(S.dataDir, "artifacts", id, "project", "Web-2.dc.html")), "the removed board's file is gone");
  assert.match(await C.ok("read_file", { id, path: "project/Details.dc.html" }), /<p>Changed<\/p>/);

  const p2 = await C.ok("get_canvas", { id, page: page.page });
  assert.deepEqual(Object.keys(p2.boards), ["Settings.dc.html"]);
  assert.deepEqual(p2.notes, {});

  const info = await C.ok("get_artifact", { id });
  assert.equal(info.canvas.boards, 4);
  assert.deepEqual(info.canvas.pages.map((p) => p.boards), [3, 1]);
  assert.match(await C.ok("open_url", { id, page: page.page }), new RegExp(`/a/${id}#page-${page.page}$`));
});

test("pages: rename and remove; the tools keep what the browser changed meanwhile", async () => {
  const { id } = await C.ok("create_artifact", { type: "design" });
  const p = await C.ok("add_page", { id, name: "Later" });
  assert.deepEqual(await C.ok("rename_page", { id, page: p.page, name: "Soon" }), { page: p.page, name: "Soon", url: `http://localhost:${new URL(S.url).port}/a/${id}#page-${p.page}` });
  await C.ok("add_note", { id, kind: "sticky", page: p.page, x: 0, y: 0, text: "On it" });
  const refused = await C.tool("remove_page", { id, page: p.page });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /force/);
  assert.match(await C.ok("remove_page", { id, page: p.page, force: true }), new RegExp(`Removed page ${p.page} and everything on it`));
  assert.equal((await C.tool("remove_page", { id, page: "p1" })).isError, true, "the last page stays");

  // The person adds a sticky in the browser between the agent's read and its write: both stay.
  const sticky = await C.ok("add_note", { id, kind: "sticky", x: 0, y: 0, text: "Agent" });
  await fetch(`${S.url}/api/artifacts/${id}/canvas/ops`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client: "tab", ops: [{ op: "note.add", id: "person", note: { x: 300, y: 0, text: "Person", w: 240, size: 16 } }] }),
  });
  await C.ok("update_note", { id, note: sticky.note, text: "Agent, changed" });
  const c = await C.ok("get_canvas", { id });
  assert.equal(c.notes.person.text, "Person");
  assert.equal(c.notes[sticky.note].text, "Agent, changed");
});

test("files, rename, duplicate, delete, and plain errors", async () => {
  const { id } = await C.ok("create_artifact", { type: "design" });
  await C.ok("write_file", { id, path: "notes/readme.txt", content: "hello" });
  assert.equal(await C.ok("read_file", { id, path: "notes/readme.txt" }), "hello");
  await C.ok("write_file", { id, path: "assets/dot.png", content: Buffer.from([0x89, 0x50, 0, 1]).toString("base64"), encoding: "base64" });
  assert.match(await C.ok("read_file", { id, path: "assets/dot.png" }), /^\(binary, 4 bytes, base64\)\niVAAAQ==$/);
  assert.ok((await C.ok("list_files", { id })).some((f) => f.path === "notes/readme.txt"));
  assert.equal((await C.ok("rename_artifact", { id, title: "Renamed" })).title, "Renamed");
  const dup = await C.ok("duplicate_artifact", { id });
  assert.equal(dup.title, "Renamed (copy)");
  assert.match(await C.ok("delete_artifact", { id: dup.id }), /trash/);
  assert.ok(!(await C.ok("list_artifacts", {})).some((a) => a.id === dup.id));

  const missing = await C.tool("get_canvas", { id: "nope" });
  assert.equal(missing.isError, true);
  assert.match(missing.text, /no artifact nope/);
  const ro = await C.tool("add_board", { id: "demo", name: "X", w: 10, h: 10, html: "x" });
  assert.equal(ro.isError, true);
  assert.match(ro.text, /read-only; duplicate_artifact/);
  const wb = (await C.ok("create_artifact", { type: "whiteboard" })).id;
  assert.match((await C.tool("add_note", { id: wb, kind: "sticky", x: 0, y: 0, text: "x" })).text, /is a whiteboard; this tool works on designs/);
  assert.match((await C.tool("add_items", { id, items: [{ kind: "sticky" }] })).text, /is a design; this tool works on whiteboards/);
});

test("a whiteboard built with the tools: a flow laid out for the agent, sections, pages, live on the open page", async () => {
  const { id } = await C.ok("create_artifact", { type: "whiteboard", title: "Launch" });
  const sub = await collectEvents(S.url, (ev) => ev.filter((e) => e.type === "changed" && e.id === id).length >= 2, 800);
  const r = await C.ok("add_items", {
    id, layout: "flow", items: [
      { ref: "a", kind: "shape", text: "Idea" },
      { ref: "b", kind: "shape", shape: "diamond", text: "Worth it?" },
      { ref: "c", kind: "shape", text: "Build" },
      { ref: "d", kind: "shape", text: "Drop" },
      { kind: "connector", from: "a", to: "b" },
      { kind: "connector", from: "b", to: "c", label: "yes" },
      { kind: "connector", from: "b", to: "d", label: "no" },
      { kind: "connector", from: "d", to: "a", label: "again" },
      { ref: "s", kind: "section", title: "Notes" },
      { kind: "sticky", text: "One", section: "s" },
      { kind: "sticky", text: "Two", section: "s" },
    ],
  });
  const at = Object.fromEntries(r.added.filter((x) => x.ref).map((x) => [x.ref, x]));
  // Left to right along the arrows; the two answers in one column, one above the other.
  assert.ok(at.a.x < at.b.x && at.b.x < at.c.x, JSON.stringify(at));
  assert.equal(at.c.x, at.d.x);
  assert.notEqual(at.c.y, at.d.y);
  // The section is under the flow and holds its stickies.
  assert.ok(at.s.y > Math.max(at.a.y + at.a.h, at.c.y + at.c.h, at.d.y + at.d.h));
  const kids = r.added.filter((x) => x.section === at.s.id);
  assert.equal(kids.length, 2);
  for (const k of kids) assert.ok(k.x >= at.s.x && k.x + k.w <= at.s.x + at.s.w && k.y + k.h <= at.s.y + at.s.h);
  assert.equal((await sub.events).filter((e) => e.type === "changed" && e.id === id).length, 1, "one batch, one event");

  const g = await C.ok("get_whiteboard", { id });
  assert.equal(g.items.length, 11);
  // The arrow back to the start runs round the row: out of the bottom, into the bottom.
  const back = g.items.find((x) => x.kind === "connector" && x.label === "again");
  assert.deepEqual([back.from, back.to], [{ item: at.d.id, side: "bottom" }, { item: at.a.id, side: "bottom" }]);
  const sticky = g.items.find((x) => x.text === "One");
  assert.equal(sticky.author, undefined, "no name on a board where no note is signed");
  assert.equal(sticky.section, at.s.id);
  assert.deepEqual(g.items.find((x) => x.kind === "connector" && x.label === "yes").to, { item: at.c.id });

  // Moving the section moves what it holds.
  const u = await C.ok("update_items", { id, items: [{ id: at.s.id, x: at.s.x + 100 }] });
  assert.equal(u.movedWithSection.length, 2);
  const g2 = await C.ok("get_whiteboard", { id });
  assert.equal(g2.items.find((x) => x.id === sticky.id).x, sticky.x + 100);

  // A connector of its own; removing an item takes its connectors along.
  const c = await C.ok("connect", { id, from: at.a.id, to: { item: at.d.id, side: "top" }, route: "straight" });
  assert.match(c.url, /#item-/);
  assert.match(await C.ok("remove_items", { id, ids: [at.d.id] }), /Removed 1 item/);
  const g3 = await C.ok("get_whiteboard", { id });
  assert.equal(g3.items.filter((x) => x.kind === "connector").length, 2);

  // Plain errors, and nothing lands when one item is wrong.
  const bad = await C.tool("add_items", { id, items: [{ kind: "sticky", text: "ok" }, { kind: "connector", from: "nope", to: at.a.id }] });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /no item or ref "nope"/);
  assert.equal((await C.ok("get_whiteboard", { id })).items.length, g3.items.length);

  // Raw ops, and the page tools work on whiteboards too.
  const o = await C.ok("whiteboard_ops", { id, ops: [{ op: "item.add", id: "t1", item: { kind: "text", x: 0, y: -200, w: 300, text: "Title", size: 48 } }] });
  assert.deepEqual(o.results, [{ id: "t1" }]);
  const p = await C.ok("add_page", { id, name: "Later" });
  await C.ok("rename_page", { id, page: p.page, name: "Soon" });
  await C.ok("add_items", { id, page: p.page, items: [{ kind: "sticky", text: "There" }] });
  assert.equal((await C.ok("get_whiteboard", { id, page: p.page })).items.length, 1);
  assert.match((await C.tool("remove_page", { id, page: p.page })).text, /force/);
  assert.match(await C.ok("remove_page", { id, page: p.page, force: true }), /and the 1 item on it/);
  assert.equal((await C.ok("get_artifact", { id })).whiteboard.pages.length, 1);
});

test("with no server running, it starts one; OPENRENDER_PUBLIC_URL sets the links", async () => {
  const port = await freePort();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-mcp-"));
  const c = mcp({ OPENRENDER_URL: `http://127.0.0.1:${port}`, OPENRENDER_DATA: data, OPENRENDER_PUBLIC_URL: "https://artifacts.example.test" });
  try {
    await handshake(c);
    const made = await c.ok("create_artifact", { type: "design", title: "Started here" });
    assert.equal(made.url, `https://artifacts.example.test/a/${made.id}`);
    const list = await (await fetch(`http://127.0.0.1:${port}/api/artifacts`)).json();
    assert.ok(list.some((a) => a.id === made.id), "the server it started answers the browser");
    assert.ok(fs.existsSync(path.join(data, "artifacts", made.id, "artifact.json")), "data in OPENRENDER_DATA");
    assert.match(c.stderr, /OpenRender on https:\/\/artifacts\.example\.test/);
    assert.ok(c.lines.every((l) => JSON.parse(l).jsonrpc === "2.0"), "stdout is protocol only");
  } finally {
    await c.end();
    fs.rmSync(data, { recursive: true, force: true });
  }
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/artifacts`), "the server stops with the MCP server");
});

test("comments: list_comments reads them when asked; reply and resolve", async () => {
  const made = await C.ok("create_artifact", { type: "design", title: "Commented" });
  const id = made.id;
  await C.ok("add_board", { id, name: "Home", w: 390, h: 844, html: "<h1>Home</h1>" });
  const post = (body) => fetch(`${S.url}/api/artifacts/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
  const a = await post({ text: "Heading blue", anchor: { board: "Home.dc.html", x: 20, y: 30 }, page: "p1" });
  const b = await post({ text: "Later", anchor: { x: 0, y: 0 }, page: "p1" });

  const got = await C.ok("list_comments", { id });
  const t = got.find((x) => x.thread === a.id);
  assert.ok(t, JSON.stringify(got));
  assert.equal(t.anchor.title, "Home");
  assert.equal(t.status, "open");
  assert.equal(t.link, `http://localhost:${new URL(S.url).port}/a/${id}#comment-${a.id}`);

  const r = await C.ok("reply_to_comment", { id, thread: a.id, text: "Made the heading blue." });
  assert.equal(r.resolved, false);
  const list = await (await fetch(`${S.url}/api/artifacts/${id}/comments`)).json();
  assert.deepEqual(list.threads.find((x) => x.id === a.id).messages[1].author, { name: "test", kind: "agent" }, "signed with the MCP client name");
  assert.equal((await C.ok("list_comments", { id })).find((x) => x.thread === a.id).status, "answered");
  assert.match(await C.ok("resolve_comment", { id, thread: a.id }), /Resolved/);

  const open = await C.ok("list_comments", { id });
  assert.deepEqual(open.map((x) => x.thread), [b.id]);
  assert.equal((await C.ok("list_comments", { id, status: "resolved" }))[0].thread, a.id);
  assert.match(await C.ok("resolve_comment", { id, thread: b.id }), /Resolved/, "any thread can be resolved once its change is made");
});

test("tweaks: set_tweaks defines them, get_tweaks reads them with the user's values; bad ones are plain errors", async () => {
  const { id } = await C.ok("create_artifact", { type: "design", title: "Tweaked" });
  const set = await C.ok("set_tweaks", { id, tweaks: [
    { id: "accent", label: "Accent", type: "color", value: "#2f6bff" },
    { id: "dark", type: "toggle", value: false },
  ] });
  assert.deepEqual(set.tweaks, ["accent (color) -> var(--accent)", "dark (toggle) -> var(--dark)"]);
  await fetch(`${S.url}/api/artifacts/${id}/tweaks`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ values: { dark: true } }) });
  const got = await C.ok("get_tweaks", { id });
  assert.equal(got.tweaks.length, 2);
  assert.deepEqual(got.values, { dark: true });
  assert.deepEqual((await C.ok("set_tweaks", { id, tweaks: [{ id: "dark", type: "toggle", value: false }] })).user_values_kept, { dark: true });
  const bad = await C.tool("set_tweaks", { id, tweaks: [{ id: "x", type: "wobble", value: 1 }] });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /type/);
});

test("boardHtml wraps a fragment and keeps a whole file, the board shim added when it has none", () => {
  const whole = '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>A</x-dc></body></html>';
  assert.equal(boardHtml(whole, 390, 844), whole);
  assert.equal(boardHtml("<!doctype html><html><body><x-dc>A</x-dc></body></html>", 390, 844), '<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>A</x-dc></body></html>');
  const wrapped = boardHtml("<x-dc><p>B</p></x-dc>", 100, 50);
  assert.match(wrapped, /<script src="\.\/support\.js">/);
  assert.equal(wrapped.match(/<x-dc>/g).length, 1, "an x-dc fragment is not wrapped twice");
  assert.match(boardHtml("<p>C</p>", 100, 50), /<x-dc>\n<helmet>[\s\S]*<p>C<\/p>\n<\/x-dc>/);
});

test("a board an agent adds without a place goes on no note either: right of the right-most board or note", async () => {
  const { id } = await C.ok("create_artifact", { type: "design", title: "Seed list" });
  await C.ok("add_board", { id, name: "One", w: 390, h: 844, html: "<p>One</p>" });
  await C.ok("add_note", { id, kind: "sticky", x: 420, y: 100, text: "Check the soil" });
  const b = await C.ok("add_board", { id, name: "Two", w: 390, h: 844, html: "<p>Two</p>" });
  assert.ok(b.x >= 420 + 200, `beside the sticky, not on it: ${b.x}`);
});
