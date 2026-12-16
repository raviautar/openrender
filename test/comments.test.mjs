// Comments and chat: the store and its API, sending to the agent and waiting for it, read-only canvases,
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

test("threads: create, reply, edit and delete own messages, resolve and reopen; every change is an event", async () => {
  const id = await design();
  const sub = await collectEvents(S.url, (ev) => ev.filter((e) => e.type === "comments" && e.id === id).length >= 6, 4000);
  await new Promise((r) => setTimeout(r, 100));

  const t = await ok("POST", `/api/artifacts/${id}/comments`, { text: "Make the heading blue", anchor: { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 }, page: "p1" });
  assert.match(t.id, /^c/);
  assert.deepEqual(t.anchor, { board: "Home.dc.html", x: 40, y: 60, cx: 40, cy: 60 });
  assert.deepEqual(t.messages[0].author, { name: "Ravi", kind: "person" });
  assert.equal(t.kind, "comment");
  assert.equal(t.queued, false);
  assert.equal(t.sentAt, null);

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

test("queue, send together, wait, answer: the agent gets each sent thread once and may resolve only those", async () => {
  const id = await design();
  const mk = (text, anchor, queued = true) => ok("POST", `/api/artifacts/${id}/comments`, { text, anchor, page: "p1", queued });
  const a = await mk("On the board", { board: "Home.dc.html", x: 10, y: 10 });
  const b = await mk("On the sticky", { note: "s1", x: 5, y: 5 });
  const c = await mk("On the canvas", { x: 900, y: 100 });
  const lone = await mk("Not queued", { x: 0, y: 0 }, false);
  assert.equal(a.queued, true);

  // An agent waits; nothing is sent yet, so it is still waiting when the person sends.
  const waiting = fetch(`${S.url}/api/comments/wait?timeout=5&name=Test%20agent`).then((r) => r.json());
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await ok("GET", "/api/agents")).listening, true);
  const sent = await ok("POST", `/api/artifacts/${id}/comments/send`);
  assert.deepEqual(new Set(sent.sent), new Set([a.id, b.id, c.id]));
  const got = await waiting;
  assert.equal(got.length, 3);
  const byId = Object.fromEntries(got.map((t) => [t.thread, t]));
  assert.deepEqual(byId[a.id].anchor, { board: "Home.dc.html", title: "Home", file: "project/Home.dc.html", x: 10, y: 10 });
  assert.equal(byId[b.id].anchor.kind, "sticky");
  assert.equal(byId[b.id].anchor.text, "A sticky");
  assert.equal(byId[c.id].anchor.canvas, true);
  assert.equal(byId[a.id].page.name, "Page 1");
  assert.equal(byId[a.id].link, `/a/${id}#comment-${a.id}`);
  assert.equal(byId[a.id].status, "sent");
  assert.equal(byId[a.id].messages[0].text, "On the board");

  // Handed out once: a second wait gets nothing new.
  assert.deepEqual(await ok("GET", "/api/comments/wait?timeout=0.3"), []);
  // ...but they are still listed as sent until answered.
  const sentList = await ok("GET", `/api/comments?status=sent&id=${id}`);
  assert.equal(sentList.length, 3);

  // Answer one, resolve one; an unsent thread can't be resolved by an agent.
  const rep = await ok("POST", `/api/artifacts/${id}/comments/${a.id}/messages`, { text: "Made it blue.", ...agent });
  assert.deepEqual(rep.messages[1].author, { name: "Test agent", kind: "agent" });
  const res = await ok("PATCH", `/api/artifacts/${id}/comments/${b.id}`, { resolved: true, ...agent });
  assert.equal(res.resolvedBy.name, "Test agent");
  const no = await call("PATCH", `/api/artifacts/${id}/comments/${lone.id}`, { resolved: true, ...agent });
  assert.equal(no.status, 403);
  assert.match(no.json.error, /was not sent to the agent/);
  const no2 = await call("POST", `/api/artifacts/${id}/comments/${lone.id}/messages`, { text: "Done", resolve: true, ...agent });
  assert.equal(no2.status, 403);
  assert.equal((await ok("GET", `/api/artifacts/${id}/comments`)).threads.find((t) => t.id === lone.id).messages.length, 1, "a refused reply leaves nothing behind");
  const both = await ok("POST", `/api/artifacts/${id}/comments/${c.id}/messages`, { text: "Moved it.", resolve: true, ...agent });
  assert.equal(both.resolved, true);

  const left = await ok("GET", `/api/comments?status=sent&id=${id}`);
  assert.deepEqual(left.map((t) => t.thread), [], "answered and resolved threads no longer wait");
  const open = await ok("GET", `/api/comments?id=${id}`);
  assert.deepEqual(new Set(open.map((t) => t.thread)), new Set([a.id, lone.id]));
  assert.equal(open.find((t) => t.thread === a.id).status, "answered");

  // Sending a single thread, and sending again after a new reply.
  await ok("POST", `/api/artifacts/${id}/comments/${lone.id}/send`);
  const again = await ok("GET", "/api/comments/wait?timeout=2");
  assert.deepEqual(again.map((t) => t.thread), [lone.id]);

  // Resolve all: the person resolves every open one.
  const all = await ok("POST", `/api/artifacts/${id}/comments/resolve-all`);
  assert.equal(all.resolved, 2);
  assert.equal((await ok("GET", `/api/comments?id=${id}&status=resolved`)).length, 4);
});

test("chat: a message is a thread sent at once; the agent's answer comes back in it", async () => {
  const id = await design();
  const waiting = fetch(`${S.url}/api/comments/wait?timeout=5`).then((r) => r.json());
  await new Promise((r) => setTimeout(r, 100));
  const m = await ok("POST", `/api/artifacts/${id}/comments`, { kind: "chat", text: "About Home: add a footer" });
  assert.equal(m.kind, "chat");
  assert.equal(m.anchor, null);
  assert.ok(m.sentAt);
  const got = await waiting;
  assert.equal(got.length, 1);
  assert.equal(got[0].kind, "chat");
  assert.equal(got[0].link, `/a/${id}#chat`);
  const r = await ok("POST", `/api/artifacts/${id}/comments/${m.id}/messages`, { text: "Added a footer to Home.", ...agent });
  assert.equal(r.messages.length, 2);
  assert.equal((await ok("GET", `/api/comments?id=${id}&status=sent`)).length, 0);
  assert.equal((await ok("GET", `/api/comments?id=${id}`)).length, 0, "chat is not listed with open comments");
  assert.equal((await ok("GET", `/api/comments?id=${id}&status=all`)).length, 1);
});

test("a pulled canvas takes comments in the overlay folder and stays untouched", async () => {
  const before = fs.readdirSync(path.join(S.canvasesDir, "demo"), { recursive: true }).sort();
  const t = await ok("POST", "/api/artifacts/demo/comments", { text: "Nice", anchor: { board: "one.dc.html", x: 1, y: 2 }, page: "a", queued: true });
  await ok("POST", "/api/artifacts/demo/comments/send");
  assert.ok(fs.existsSync(path.join(S.dataDir, "overlay", "demo", "comments.json")));
  assert.deepEqual(fs.readdirSync(path.join(S.canvasesDir, "demo"), { recursive: true }).sort(), before);
  const got = await ok("GET", "/api/comments/wait?timeout=2");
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
  const on = await ok("POST", `/api/artifacts/${wb.id}/comments`, { text: "Which Friday?", anchor: { item: "st", x: 170, y: 8, cx: 210, cy: 48 }, page: "p1", queued: true });
  assert.deepEqual(on.anchor, { item: "st", x: 170, y: 8, cx: 210, cy: 48 });
  await ok("POST", `/api/artifacts/${wb.id}/comments/send`);
  const got = await ok("GET", "/api/comments/wait?timeout=1");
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
    const sub = await collectEvents(T.url, (ev) => ev.filter((e) => e.type === "thumb").length >= 2, 6000);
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
    assert.deepEqual(r, { available: false, thumbs: {}, pending: 0 });
    // No agent has waited on this server: the pages say nobody is listening.
    assert.deepEqual(await (await fetch(`${none.url}/api/agents`)).json(), { listening: false, waiting: 0, lastSeenAt: null });
  } finally { await none.stop(); }
});
