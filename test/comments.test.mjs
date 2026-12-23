// Comments and chat: the store and its API, the agent reading and answering them, read-only canvases,
// and board thumbnails taken by a (stand-in) headless browser.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ user: "Ravi" }); });
after(async () => { await S.stop(); });

async function call(method, p, body) {
  const res = await fetch(S.url + p, {
    method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}
const ok = async (method, p, body) => {
  const r = await call(method, p, body);
  assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
};
const agent = { as: "agent", name: "Test agent" };

async function design() {
  const a = await ok("POST", "/api/artifacts", { type: "design", title: "Comments" });
  await ok("POST", `/api/artifacts/${a.id}/canvas/ops`, { ops: [
    { op: "board.add", file: "Home.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: "<!doctype html><p>Home</p>" },
    { op: "note.add", id: "s1", note: { page: "p1", x: 0, y: 900, w: 240, text: "A sticky" } },
  ] });
  return a.id;
}

test("a board or a note that was moved and then deleted: its pins stay where it last was, and undo puts them back on it", async () => {
  const id = await design();
  const ops = (list) => ok("POST", `/api/artifacts/${id}/canvas/ops`, { ops: list });
  await ops([{ op: "page.add", page: { id: "p9", name: "Later" } }]);
  const on = await ok("POST", `/api/artifacts/${id}/comments`, { text: "On the board", anchor: { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 }, page: "p1" });
  const sticky = await ok("POST", `/api/artifacts/${id}/comments`, { text: "On the sticky", anchor: { note: "s1", x: 10, y: 5, cx: 10, cy: 905 }, page: "p1" });
  const free = await ok("POST", `/api/artifacts/${id}/comments`, { text: "On the canvas", anchor: { x: 7, y: 8 }, page: "p1" });
  await ops([{ op: "board.update", file: "Home.dc.html", set: { x: 1000, y: 500, page: "p9" } }, { op: "note.update", id: "s1", set: { x: 300 } }]);
  const r = await ops([{ op: "board.remove", file: "Home.dc.html" }, { op: "note.remove", id: "s1" }]);
  assert.ok(!("gone" in r));
  const by = Object.fromEntries((await ok("GET", `/api/artifacts/${id}/comments`)).threads.map((t) => [t.id, t]));
  assert.deepEqual([by[on.id].anchor, by[on.id].page], [{ board: "Home.dc.html", x: 40, y: 60, cx: 1040, cy: 560 }, "p9"]);
  assert.deepEqual([by[sticky.id].anchor, by[sticky.id].page], [{ note: "s1", x: 10, y: 5, cx: 310, cy: 905 }, "p1"]);
  assert.deepEqual(by[free.id].anchor, { x: 7, y: 8 });
});

test("threads: create, reply, edit and delete own messages, resolve and reopen; every change is an event", async () => {
  const id = await design();
  const sub = await collectEvents(S.url, (ev) => ev.filter((e) => e.type === "comments" && e.id === id).length >= 6, 4000);
  await new Promise((r) => setTimeout(r, 100));

  const t = await ok("POST", `/api/artifacts/${id}/comments`, { text: "Make the heading blue", anchor: { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 }, page: "p1" });
  assert.match(t.id, /^c/);
  assert.deepEqual(t.anchor, { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 });
  assert.deepEqual(t.messages[0].author, { name: "Ravi", kind: "person" });
  assert.equal(t.kind, "comment");
  assert.ok(!("queued" in t) && !("sentAt" in t), "a thread is not sent anywhere");

  const r = await ok("POST", `/api/artifacts/${id}/comments/${t.id}/messages`, { text: "And bigger" });
  assert.equal(r.messages.length, 2);
  const mid = r.messages[1].id;
  const e = await ok("PATCH", `/api/artifacts/${id}/comments/${t.id}/messages/${mid}`, { text: "And a bit bigger" });
  assert.equal(e.messages[1].text, "And a bit bigger");
  assert.ok(e.messages[1].editedAt);
  // An agent can't edit or delete the person's words.
  assert.equal((await call("PATCH", `/api/artifacts/${id}/comments/${t.id}/messages/${mid}`, { text: "x", ...agent })).status, 403);
  assert.equal((await call("DELETE", `/api/artifacts/${id}/comments/${t.id}/messages/${mid}`, agent)).status, 403);
  const d = await ok("DELETE", `/api/artifacts/${id}/comments/${t.id}/messages/${mid}`);
  assert.equal(d.messages.length, 1);

  const res = await ok("PATCH", `/api/artifacts/${id}/comments/${t.id}`, { resolved: true });
  assert.equal(res.resolved, true);
  assert.equal(res.resolvedBy.kind, "person");
  const back = await ok("PATCH", `/api/artifacts/${id}/comments/${t.id}`, { resolved: false });
  assert.equal(back.resolved, false);

  const list = await ok("GET", `/api/artifacts/${id}/comments`);
  assert.equal(list.user.name, "Ravi");
  assert.equal(list.threads.length, 1);
  const file = JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "comments.json"), "utf8"));
  assert.equal(file.threads[0].id, t.id);

  const events = (await sub.events).filter((x) => x.type === "comments" && x.id === id);
  assert.ok(events.length >= 6);
  assert.ok(events.every((x) => x.thread === t.id));

  // Deleting the first message deletes the thread; bad input is refused in plain words.
  assert.equal((await call("POST", `/api/artifacts/${id}/comments`, { text: "  " })).status, 400);
  assert.equal((await call("POST", `/api/artifacts/${id}/comments`, { text: "x", anchor: { x: "a", y: 1 } })).status, 400);
  assert.equal((await call("POST", `/api/artifacts/${id}/comments/nope/messages`, { text: "x" })).status, 404);
  assert.equal((await ok("DELETE", `/api/artifacts/${id}/comments/${t.id}`)).deleted, true);
  assert.equal((await ok("GET", `/api/artifacts/${id}/comments`)).threads.length, 0);
});

test("the agent reads comments when asked: where each sits, open or answered, and it may resolve any of them", async () => {
  const id = await design();
  const mk = (text, anchor) => ok("POST", `/api/artifacts/${id}/comments`, { text, anchor, page: "p1" });
  const a = await mk("On the board", { board: "Home.dc.html", x: 10, y: 10 });
  const b = await mk("On the sticky", { note: "s1", x: 5, y: 5 });
  const c = await mk("On the canvas", { x: 900, y: 100 });
  const d = await mk("Later", { x: 0, y: 0 });

  const got = await ok("GET", `/api/comments?id=${id}&as=agent`);
  assert.deepEqual(got.map((t) => t.thread), [a.id, b.id, c.id, d.id], "oldest first");
  const byId = Object.fromEntries(got.map((t) => [t.thread, t]));
  assert.deepEqual(byId[a.id].anchor, { board: "Home.dc.html", title: "Home", file: "project/Home.dc.html", x: 10, y: 10 });
  assert.equal(byId[b.id].anchor.kind, "sticky");
  assert.equal(byId[b.id].anchor.text, "A sticky");
  assert.equal(byId[c.id].anchor.canvas, true);
  assert.equal(byId[a.id].page.name, "Page 1");
  assert.equal(byId[a.id].link, `/a/${id}#comment-${a.id}`);
  assert.equal(byId[a.id].status, "open");
  assert.equal(byId[a.id].messages[0].text, "On the board");
  assert.ok(!("sentAt" in byId[a.id]));

  // Nothing sends comments to an agent or waits for them any more.
  assert.ok((await call("POST", `/api/artifacts/${id}/comments/send`)).status >= 400);
  assert.ok((await call("POST", `/api/artifacts/${id}/comments/${a.id}/send`)).status >= 400);
  assert.equal((await call("GET", "/api/comments/wait?timeout=0.1")).status, 404);
  assert.equal((await call("GET", "/api/agents")).status, 404);
  assert.equal((await call("GET", `/api/comments?id=${id}&status=sent`)).status, 400);
  assert.equal((await call("PATCH", `/api/artifacts/${id}/comments/${d.id}`, { queued: true })).status, 400);

  // Answer one, resolve two: the agent may resolve any thread once its change is made.
  const rep = await ok("POST", `/api/artifacts/${id}/comments/${a.id}/messages`, { text: "Made it blue.", ...agent });
  assert.deepEqual(rep.messages[1].author, { name: "Test agent", kind: "agent" });
  const res = await ok("PATCH", `/api/artifacts/${id}/comments/${b.id}`, { resolved: true, ...agent });
  assert.equal(res.resolvedBy.name, "Test agent");
  const both = await ok("POST", `/api/artifacts/${id}/comments/${c.id}/messages`, { text: "Moved it.", resolve: true, ...agent });
  assert.equal(both.resolved, true);

  let open = await ok("GET", `/api/comments?id=${id}`);
  assert.deepEqual(open.map((t) => t.thread), [a.id, d.id]);
  assert.equal(open[0].status, "answered", "the agent spoke last");
  // The person answers back: it's open again.
  await ok("POST", `/api/artifacts/${id}/comments/${a.id}/messages`, { text: "Bigger too" });
  open = await ok("GET", `/api/comments?id=${id}`);
  assert.equal(open[0].status, "open");

  // Resolve all: the person resolves every open one.
  const all = await ok("POST", `/api/artifacts/${id}/comments/resolve-all`);
  assert.equal(all.resolved, 2);
  assert.equal((await ok("GET", `/api/comments?id=${id}&status=resolved`)).length, 4);
});

test("a thread from before sending was taken out still reads: its old send fields are ignored", async () => {
  const id = await design();
  const at = new Date().toISOString();
  const old = { id: "cOld", kind: "comment", anchor: { x: 1, y: 2 }, page: "p1", createdAt: at, resolved: false, resolvedAt: null, resolvedBy: null,
    queued: true, sentAt: at, deliveredAt: at, messages: [{ id: "m1", author: { name: "Ravi", kind: "person" }, text: "Old one", at }] };
  fs.writeFileSync(path.join(S.dataDir, "artifacts", id, "comments.json"), JSON.stringify({ v: 1, threads: [old] }));
  const [t] = await ok("GET", `/api/comments?id=${id}`);
  assert.equal(t.thread, "cOld");
  assert.equal(t.status, "open");
  assert.ok(!("sentAt" in t));
  assert.equal((await ok("PATCH", `/api/artifacts/${id}/comments/cOld`, { resolved: true, ...agent })).resolved, true);
});

test("chat: a message is a thread; the agent reads it with the open ones until it answers", async () => {
  const id = await design();
  const m = await ok("POST", `/api/artifacts/${id}/comments`, { kind: "chat", text: "About Home: add a footer" });
  assert.equal(m.kind, "chat");
  assert.equal(m.anchor, null);
  assert.ok(!("sentAt" in m));
  const open = await ok("GET", `/api/comments?id=${id}`);
  assert.equal(open.length, 1);
  assert.equal(open[0].kind, "chat");
  assert.equal(open[0].status, "open");
  assert.equal(open[0].link, `/a/${id}#chat`);
  const r = await ok("POST", `/api/artifacts/${id}/comments/${m.id}/messages`, { text: "Added a footer to Home.", ...agent });
  assert.equal(r.messages.length, 2);
  assert.equal((await ok("GET", `/api/comments?id=${id}`)).length, 0, "an answered chat message is not open");
  const all = await ok("GET", `/api/comments?id=${id}&status=all`);
  assert.equal(all.length, 1);
  assert.equal(all[0].status, "answered");
  await ok("POST", `/api/artifacts/${id}/comments/${m.id}/messages`, { text: "And a link to Contact" });
  assert.equal((await ok("GET", `/api/comments?id=${id}`)).length, 1, "the person wrote again");
});

test("a pulled canvas takes comments in the overlay folder and stays untouched", async () => {
  const before = fs.readdirSync(path.join(S.canvasesDir, "demo"), { recursive: true }).sort();
  const t = await ok("POST", "/api/artifacts/demo/comments", { text: "Nice", anchor: { board: "one.dc.html", x: 1, y: 2 }, page: "a" });
  assert.ok(fs.existsSync(path.join(S.dataDir, "overlay", "demo", "comments.json")));
  assert.deepEqual(fs.readdirSync(path.join(S.canvasesDir, "demo"), { recursive: true }).sort(), before);
  const got = await ok("GET", "/api/comments?id=demo&as=agent");
  const mine = got.find((x) => x.thread === t.id);
  assert.equal(mine.artifact.readOnly, true);
  assert.equal(mine.anchor.title, "One");
  assert.equal(mine.page.name, "First");
  await ok("POST", `/api/artifacts/demo/comments/${t.id}/messages`, { text: "Thanks", resolve: true, ...agent });
  assert.equal((await ok("GET", "/api/artifacts/demo/comments")).threads[0].resolved, true);
  // A duplicate does not take the comments along.
  const own = await design();
  await ok("POST", `/api/artifacts/${own}/comments`, { text: "Mine", anchor: { x: 0, y: 0 } });
  const dup = await ok("POST", `/api/artifacts/${own}/duplicate`);
  assert.equal((await ok("GET", `/api/artifacts/${dup.id}/comments`)).threads.length, 0);
});

test("an item of a whiteboard that was moved and then deleted: its pin stays where it last was", async () => {
  const b = await ok("POST", "/api/artifacts", { type: "whiteboard", title: "Moved" });
  const ops = (list) => ok("POST", `/api/artifacts/${b.id}/board/ops`, { ops: list });
  await ops([{ op: "item.add", id: "st", item: { kind: "sticky", x: 40, y: 40, w: 180, h: 180, text: "Ship" } }]);
  const t = await ok("POST", `/api/artifacts/${b.id}/comments`, { text: "When?", anchor: { item: "st", x: 10, y: 20, cx: 50, cy: 60 }, page: "p1" });
  await ops([{ op: "item.update", id: "st", set: { x: 900, y: 700 } }]);
  const r = await ops([{ op: "item.remove", id: "st" }]);
  assert.equal("gone" in r, false);
  const now = (await ok("GET", `/api/artifacts/${b.id}/comments`)).threads.find((x) => x.id === t.id);
  assert.deepEqual([now.anchor.cx, now.anchor.cy], [910, 720]);
});

test("a whiteboard takes comments too", async () => {
  const wb = await ok("POST", "/api/artifacts", { type: "whiteboard" });
  const t = await ok("POST", `/api/artifacts/${wb.id}/comments`, { text: "Here", anchor: { x: 120, y: 80 } });
  assert.deepEqual(t.anchor, { x: 120, y: 80 });
  const listed = await ok("GET", `/api/comments?id=${wb.id}`);
  assert.equal(listed[0].artifact.type, "whiteboard");
  assert.deepEqual(listed[0].anchor, { canvas: true, x: 120, y: 80 });

  // A pin on an item: the agent reads what the item is and what it says, and the section it is in.
  await ok("POST", `/api/artifacts/${wb.id}/board/ops`, { ops: [
    { op: "item.add", id: "sec", item: { kind: "section", x: 0, y: 0, w: 600, h: 400, title: "Ideas" } },
    { op: "item.add", id: "st", item: { kind: "sticky", x: 40, y: 40, w: 180, h: 180, text: "Ship on Friday", parent: "sec" } },
  ] });
  const on = await ok("POST", `/api/artifacts/${wb.id}/comments`, { text: "Which Friday?", anchor: { item: "st", x: 170, y: 8, cx: 210, cy: 48 }, page: "p1" });
  assert.deepEqual(on.anchor, { item: "st", x: 170, y: 8, cx: 210, cy: 48 });
  const got = await ok("GET", `/api/comments?id=${wb.id}&as=agent`);
  const mine = got.find((t) => t.thread === on.id);
  assert.deepEqual(mine.anchor, { item: "st", kind: "sticky", text: "Ship on Friday", section: "Ideas", x: 170, y: 8 });
  assert.equal(mine.page.name, "Page 1");
  // When the item is gone, the thread says so.
  await ok("POST", `/api/artifacts/${wb.id}/board/ops`, { ops: [{ op: "item.remove", id: "st" }] });
  const after = (await ok("GET", `/api/comments?id=${wb.id}`)).find((t) => t.thread === on.id);
  assert.equal(after.anchor.gone, true);
});

test("thumbnails: a headless browser takes one per board, kept by the board file's hash", async () => {
  // A stand-in for Chrome: writes a small file where --screenshot says, and logs its window size.
  const fake = path.join(S.base, "fake-browser.mjs");
  const log = path.join(S.base, "fake-browser.log");
  fs.writeFileSync(fake, `#!/usr/bin/env node
import fs from "node:fs";
const shot = process.argv.find((a) => a.startsWith("--screenshot=")).slice(13);
const size = process.argv.find((a) => a.startsWith("--window-size=")).slice(14);
const url = process.argv[process.argv.length - 1];
fs.appendFileSync(${JSON.stringify(log)}, size + " " + url + "\\n");
fs.writeFileSync(shot, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
`);
  fs.chmodSync(fake, 0o755);
  const T = await startServer({ browser: fake, watch: false });
  try {
    const a = await (await fetch(T.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "design" }) })).json();
    await fetch(`${T.url}/api/artifacts/${a.id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [
      { op: "board.add", file: "Phone.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844 }, html: "<p>phone</p>" },
      { op: "board.add", file: "Web.dc.html", entry: { page: "p1", x: 500, y: 0, w: 1440, h: 900 }, html: "<p>web</p>" },
    ] }) });
    const sub = await collectEvents(T.url, (ev) => ev.filter((e) => e.type === "thumb").length >= 2, 30000);
    await new Promise((r) => setTimeout(r, 100));
    const first = await (await fetch(`${T.url}/api/artifacts/${a.id}/thumbs?page=p1`)).json();
    assert.equal(first.available, true);
    assert.equal(first.pending, 2);
    const evs = (await sub.events).filter((e) => e.type === "thumb");
    assert.equal(evs.length, 2);
    const again = await (await fetch(`${T.url}/api/artifacts/${a.id}/thumbs?page=p1`)).json();
    assert.equal(again.pending, 0);
    assert.match(again.thumbs["Phone.dc.html"], /^\/thumbs\/[0-9a-f]{16}-390x844\.jpg$/);
    assert.match(again.thumbs["Web.dc.html"], /-1440x900\.jpg$/);
    const img = await fetch(T.url + again.thumbs["Web.dc.html"]);
    assert.equal(img.status, 200);
    assert.match(img.headers.get("cache-control"), /immutable/);
    // At most 480 px wide: the phone at full size, the web page scaled to a third.
    const lines = fs.readFileSync(log, "utf8").trim().split("\n");
    assert.ok(lines.some((l) => l.startsWith(`390,844 ${T.url}/a/${a.id}/files/project/Phone.dc.html`)), "a phone board is opened as it is");
    assert.ok(lines.some((l) => l.startsWith("480,300 ") && l.includes("/viewer/thumb.html?src=")), "a wide board is scaled down");
    // A changed board gets a new one.
    await fetch(`${T.url}/api/artifacts/${a.id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "Phone.dc.html", html: "<p>phone 2</p>" }] }) });
    const changed = await (await fetch(`${T.url}/api/artifacts/${a.id}/thumbs?page=p1`)).json();
    assert.equal(changed.pending, 1);
    assert.equal(changed.thumbs["Phone.dc.html"], undefined);
    assert.equal((await fetch(T.url + "/thumbs/../../x.jpg")).status, 404);
  } finally {
    await T.stop();
  }
  const none = await startServer({ browser: null, watch: false });
  try {
    const r = await (await fetch(`${none.url}/api/artifacts/demo/thumbs?page=a`)).json();
    assert.deepEqual(r, { available: false, thumbs: {}, pending: 0, missing: [], left: 0 });
  } finally { await none.stop(); }
});

test("a doc comment's anchor moves with its edited words; other comments' anchors don't", async () => {
  const a = await ok("POST", "/api/artifacts", { type: "doc", title: "Anchors" });
  const t = await ok("POST", `/api/artifacts/${a.id}/comments`, { text: "Split this?", anchor: { tab: "t1", quote: "The team met on Thursday.", before: "", after: "", hint: 0 }, page: "t1" });
  const m = await ok("PATCH", `/api/artifacts/${a.id}/comments/${t.id}`, { anchor: { tab: "t9", quote: "The team met on Friday.", before: "", after: "", hint: 0, blockText: "The team met on Friday." } });
  assert.equal(m.anchor.quote, "The team met on Friday.");
  assert.equal(m.anchor.tab, "t1", "the tab stays the comment's own");
  assert.equal((await call("PATCH", `/api/artifacts/${a.id}/comments/${t.id}`, { anchor: { quote: "  " } })).status, 400);
  const id = await design();
  const pin = await ok("POST", `/api/artifacts/${id}/comments`, { text: "Pin", anchor: { board: "Home.dc.html", x: 1, y: 1 }, page: "p1" });
  assert.equal((await call("PATCH", `/api/artifacts/${id}/comments/${pin.id}`, { anchor: { quote: "x" } })).status, 400);
});
