// Undo and redo of a design's edits while an agent edits it too (viewer/canvas-undo.js): a step takes back what it did
// and nothing else, on the page and on the server, boards' files included.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createDesignSave } from "../viewer/design-save.js";
import { saveNotice } from "../viewer/save-queue.js";
import { startServer } from "./helpers.mjs";
import { applyOps, invertOps, normalize, duplicatePageOps, BLANK_BOARD } from "../viewer/canvas-ops.js";
import { applyEdits, followsOn, undoOp, withoutGone } from "../viewer/canvas-undo.js";

const base = () => normalize({
  pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }],
  boards: { "A.dc.html": { page: "p1", x: 0, y: 0, w: 100, h: 100, title: "A" } }, order: ["A.dc.html"],
  notes: {
    n1: { text: "Hello", x: 10, y: 10, w: 200, page: "p1" }, n2: { text: "Other", x: 50, y: 50, w: 200, page: "p1" },
    a1: { kind: "arrow", x: 20, y: 20, x2: 300, y2: 300, from: "n:n1", page: "p1" },
  }, noteOrder: ["n1", "n2", "a1"],
});
// One step as the page makes it: {after, undo(canvas, how), redo(canvas, how)}.
function step(c, ops, html = {}) {
  const out = applyEdits(c, ops), inverse = invertOps(c, out.ops, (f) => html[f]);
  return {
    after: out.canvas, ops: out.ops, inverse,
    undo: (now, how) => applyEdits(now, [undoOp(inverse, out.ops)], how),
    redo: (now, how) => applyEdits(now, [undoOp(out.ops, inverse)], how),
  };
}
const agent = (c, ...ops) => applyEdits(c, ops).canvas;

test("with nobody else there, undo gives the canvas back and redo does it again, for every kind of step", () => {
  const c = base();
  const html = { "A.dc.html": "<p>A</p>" };
  const dup = duplicatePageOps(c, "p1", html).ops;
  const locked = { page: "p1", x: 5, y: 5, w: 9, h: 9, locked: true };
  for (const ops of [
    [{ op: "note.add", id: "n9", note: { text: "New", x: 1, y: 1, page: "p1" } }],
    [{ op: "note.add", id: "n9", note: { text: "New", x: 1, y: 1, locked: true, page: "p1" } }],
    [{ op: "note.update", id: "n1", set: { x: 99, y: 99, text: "Bye", bold: true } }],
    [{ op: "note.remove", id: "n2" }],
    [{ op: "board.add", file: "B.dc.html", entry: locked, html: "<p>B</p>" }],
    [{ op: "board.update", file: "A.dc.html", set: { x: 40, title: null } }],
    [{ op: "board.remove", file: "A.dc.html" }],
    [{ op: "page.add", page: { id: "p3", name: "  Three  " } }],
    [{ op: "page.update", id: "p2", set: { name: "Deux" } }],
    [{ op: "page.remove", id: "p1", force: true }],
    [{ op: "page.move", id: "p2", at: 0 }],
    [{ op: "order.set", noteOrder: ["a1", "n1", "n2"] }],
    dup,
  ]) {
    const s = step(c, ops, html), name = JSON.stringify(ops).slice(0, 80);
    const back = s.undo(s.after);
    assert.deepEqual(back.canvas, c, name);
    assert.deepEqual(back.kept, [], name);
    const again = s.redo(back.canvas);
    assert.deepEqual(again.canvas, s.after, "redo " + name);
    assert.deepEqual(s.undo(again.canvas).canvas, c, "undo again " + name);
  }
});

test("an agent rewrote the note I had changed: undo leaves its words, and takes back the rest of mine", () => {
  const s = step(base(), [{ op: "note.update", id: "n1", set: { text: "Mine", bold: true } }, { op: "note.update", id: "n2", set: { text: "Mine too" } }]);
  const now = agent(s.after, { op: "note.update", id: "n1", set: { text: "The agent's" } });
  const u = s.undo(now);
  assert.equal(u.canvas.notes.n1.text, "The agent's");
  assert.equal(u.canvas.notes.n1.bold, undefined);
  assert.equal(u.canvas.notes.n2.text, "Other");
  assert.deepEqual(u.kept, ["n:n1"]);
  const r = s.redo(u.canvas);
  assert.equal(r.canvas.notes.n1.text, "The agent's", "redo leaves them too");
  assert.equal(r.canvas.notes.n2.text, "Mine too");
});

test("a place goes back whole or not at all", () => {
  const s = step(base(), [{ op: "note.update", id: "n2", set: { x: 500, y: 500 } }]);
  const now = agent(s.after, { op: "note.update", id: "n2", set: { x: 700 } });
  assert.throws(() => s.undo(now), /changed since/);
});

test("a move undone with the arrow following, also when the agent has moved the sticky on", () => {
  const s = step(base(), [{ op: "note.update", id: "n1", set: { x: 110, y: 10 } }]);
  assert.equal(s.after.notes.a1.x, 120, "the arrow came along");
  assert.equal(s.undo(s.after).canvas.notes.a1.x, 20);
  const now = agent(s.after, { op: "note.update", id: "n1", set: { x: 400, y: 400 } });
  assert.throws(() => s.undo(now), /changed since/);
});

test("undo of something I added leaves it once an agent changed it, and a board once its file was filled", () => {
  const s = step(base(), [{ op: "note.add", id: "n9", note: { text: "", x: 1, y: 1, page: "p1" } }]);
  assert.throws(() => s.undo(agent(s.after, { op: "note.update", id: "n9", set: { text: "Filled" } })), /changed since/);
  const b = step(base(), [{ op: "board.add", file: "B.dc.html", entry: { page: "p1", x: 0, y: 0, w: 9, h: 9 }, html: BLANK_BOARD }]);
  const out = b.undo(b.after);
  assert.ok(!out.canvas.boards["B.dc.html"]);
  assert.throws(() => b.undo(b.after, { hashOf: () => "another" }), /changed since/);
});

test("undo of a duplicated page with an agent's edit on it, and redo of a deleted page the agent added to, do nothing", () => {
  const c = base();
  const d = step(c, duplicatePageOps(c, "p1", {}).ops);
  const id = Object.keys(d.after.notes).find((k) => !c.notes[k] && d.after.notes[k].text === "Hello");
  assert.throws(() => d.undo(agent(d.after, { op: "note.update", id, set: { text: "Edited" } })), /changed since/);
  const del = step(c, [{ op: "page.remove", id: "p1", force: true }]);
  const back = del.undo(del.after).canvas;
  assert.throws(() => del.redo(agent(back, { op: "note.add", id: "new", note: { text: "Agent", x: 0, y: 0, page: "p1" } })), /changed since/);
  assert.throws(() => del.redo(agent(back, { op: "board.update", file: "A.dc.html", set: { title: "Agent" } })), /changed since/);
});

test("undo of a delete whose page is gone brings it back on the page shown", () => {
  const s = step(base(), [{ op: "note.remove", id: "n2" }]);
  const now = agent(s.after, { op: "page.remove", id: "p1", force: true });
  const u = s.undo(now, { defaultPage: "p2" });
  assert.equal(u.canvas.notes.n2.page, "p2");
  assert.equal(u.canvas.notes.n2.text, "Other");
});

test("an agent locked it since, or restacked: that stays", () => {
  const s = step(base(), [{ op: "note.update", id: "n2", set: { x: 500, color: "#111111" } }]);
  const u = s.undo(agent(s.after, { op: "note.update", id: "n2", set: { locked: true } }));
  assert.equal(u.canvas.notes.n2.x, 500);
  assert.equal(u.canvas.notes.n2.color, undefined);
  const o = step(base(), [{ op: "order.set", noteOrder: ["n2", "n1", "a1"] }]);
  assert.throws(() => o.undo(agent(o.after, { op: "order.set", noteOrder: ["a1", "n2", "n1"] })), /changed since/);
  const more = o.undo(agent(o.after, { op: "note.add", id: "n7", note: { text: "x", x: 0, y: 0 } }));
  assert.deepEqual(more.canvas.noteOrder, ["n1", "n2", "a1", "n7"], "a note added since keeps its place on top");
});

test("a person and an agent at random: undoing all of mine, in order, never loses one of the agent's", () => {
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let run = 0; run < 120; run++) {
    let c = base(), k = 0;
    const steps = [], theirs = new Map();
    for (let i = 0; i < 14; i++) {
      const mine = rnd(3) > 0, ids = Object.keys(c.notes).filter((id) => id !== "a1"), id = ids[rnd(ids.length)];
      const tag = (mine ? "me " : "agent ") + run + "." + i;
      const op = [
        () => ({ op: "note.add", id: "x" + run + "_" + k++, note: { text: tag, x: i, y: i, page: "p1" } }),
        () => ({ op: "note.update", id, set: { text: tag } }),
        () => ({ op: "note.update", id, set: { x: 1000 + i, y: i } }),
        () => (mine && ids.length > 1 ? { op: "note.remove", id } : { op: "note.update", id, set: { text: tag } }),
      ][rnd(4)]();
      if (mine) { const s = step(c, [op]); steps.push(s); c = s.after; if (op.op === "note.remove" || op.set?.text) theirs.delete(op.id); } else {
        c = agent(c, op);
        if (op.set?.text) theirs.set(op.id, tag); else if (op.note) theirs.set(op.id, tag);
      }
    }
    for (const s of steps.reverse()) try { c = s.undo(c).canvas; } catch (e) { assert.match(e.message, /changed since/); }
    for (const [id, text] of theirs) assert.equal(c.notes[id]?.text, text, `run ${run}: the agent's words on ${id}`);
  }
});

let S;
before(async () => { S = await startServer(); });
after(async () => { await S.stop(); });
const post = async (p, body) => { const r = await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json() }; };

test("the server checks again: a board an agent filled a moment before the undo arrived stays, and the page is told", async () => {
  const id = (await post("/api/artifacts", { type: "design" })).json.id;
  const send = (ops) => post(`/api/artifacts/${id}/canvas/ops`, { ops });
  const read = async () => (await (await fetch(`${S.url}/api/artifacts/${id}/canvas`)).json()).canvas;
  const c0 = await read();
  const s = step(c0, [
    { op: "board.add", file: "New.dc.html", entry: { x: 0, y: 0, w: 100, h: 100, page: c0.pages[0].id }, html: BLANK_BOARD },
    { op: "note.add", id: "n1", note: { text: "mine", x: 0, y: 0, page: c0.pages[0].id } }]);
  assert.equal((await send(s.ops)).status, 200);
  await send([{ op: "board.html", file: "New.dc.html", html: "<p>The agent's page</p>" }]);
  const r = await send([undoOp(s.inverse, s.ops)]);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.kept, ["b:New.dc.html"]);
  const c1 = await read();
  assert.ok(c1.boards["New.dc.html"] && !c1.notes.n1);
  const file = fs.readdirSync(path.join(S.dataDir, "artifacts", id), { recursive: true }).find((f) => f.endsWith("New.dc.html"));
  assert.match(fs.readFileSync(path.join(S.dataDir, "artifacts", id, file), "utf8"), /The agent's page/);
  const no = await send([undoOp(s.inverse, s.ops)]);
  assert.equal(no.status, 400);
  assert.match(no.json.error, /changed since/);
  // Untouched, it goes as before.
  const t = step(await read(), [{ op: "board.add", file: "Two.dc.html", entry: { x: 0, y: 0, w: 100, h: 100, page: c0.pages[0].id }, html: "<b>2</b>" }]);
  await send(t.ops);
  assert.equal((await send([undoOp(t.inverse, t.ops)])).json.kept, undefined);
  assert.ok(!(await read()).boards["Two.dc.html"]);
  assert.equal((await send([{ op: "undo.step", ops: [{ op: "nope" }], left: [] }])).status, 400);
});

test("one of several things being moved is gone: the ops left move the others", () => {
  const c = agent(base(), { op: "note.remove", id: "n2" });
  const ops = [
    { op: "note.update", id: "n1", set: { x: 5 } }, { op: "note.update", id: "n2", set: { x: 6 } }, { op: "board.update", file: "A.dc.html", set: { x: 7 } },
    { op: "board.update", file: "Gone.dc.html", set: { x: 8 } }, { op: "note.add", id: "n7", note: { text: "x", x: 0, y: 0, page: "p1" } }, { op: "note.update", id: "n7", set: { x: 9 } },
  ];
  assert.throws(() => applyEdits(c, ops));
  const left = withoutGone(c, ops);
  assert.deepEqual(left, [ops[0], ops[2], ops[4], ops[5]]);
  const out = applyEdits(c, left).canvas;
  assert.deepEqual([out.notes.n1.x, out.boards["A.dc.html"].x, out.notes.n7.x], [5, 7, 9]);
});

// A design page's edits on their way (viewer/design-save.js) to a server played here: answer(ops, how many posts, batch,
// t) is what it does with one, else null. Waits are over at once.
function sender(server, answer) {
  const S = { a: { id: "x" }, waiting: new Set(), ackSeq: 0, server: base(), data: base(), pageId: "p1" };
  const t = { S, posts: [], said: [], dropped: [], waits: [], kept: [], through: new Set() };
  const fetch = async (_, { body, keepalive }) => {
    const { ops, batch, batches } = JSON.parse(body);
    if (batches) { if (batches.length) t.kept.push(keepalive); for (const b of batches) t.posts.push(b.ops); return new Response("{}", { status: t.check ?? 200 }); }
    assert.match(batch, /^b/);
    t.posts.push(ops);
    const other = await answer?.(ops, t.posts.length, batch, t);
    if (other) return other;
    if (t.through.has(batch)) return { ok: true, status: 200, json: async () => ({ seq: t.posts.length, rev: "r", repeated: true }) };
    try { server.c = applyEdits(server.c, ops).canvas; t.through.add(batch); return { ok: true, status: 200, json: async () => ({ seq: t.posts.length, rev: "r" }) }; }
    catch (e) { return { ok: false, status: 400, json: async () => ({ error: e.message }) }; }
  };
  const toast = (text) => { t.said.push(text); return { remove() {} }; };
  const save = createDesignSave({
    S, id: "x", client: "me", toast, read: async () => null, reload: async () => { S.server = server.c; }, commit() {}, dropped: (m) => t.dropped.push(m),
    onState: saveNotice(toast, () => save.Q), queue: { fetch, storeKey: null, wait: (n) => { t.waits.push(Math.min(15000, 1000 * 2 ** (n - 1))); return 0; }, online: () => true },
  });
  Object.defineProperty(S, "pending", { get: () => save.Q.pending });
  t.add = (...ops) => save.Q.add(ops, { files: [] });
  t.send = async () => { while (save.Q.size || save.Q.state.state !== "idle") await new Promise((r) => setTimeout(r, 1)); };
  t.save = save;
  return t;
}
const move = (id, x = 77) => ({ op: "note.update", id, set: { x } });

test("a save refused because one thing in it was deleted is sent again without it, once", async () => {
  const server = { c: agent(base(), { op: "note.remove", id: "n2" }) }, t = sender(server);
  t.add(move("n1"), move("n2"));
  await t.send();
  assert.deepEqual(t.posts.map((o) => o.map((x) => x.id)), [["n1", "n2"], ["n1"]]);
  assert.equal(server.c.notes.n1.x, 77);
  assert.deepEqual([t.S.pending.length, t.dropped.length], [0, 0]);
  t.add(move("n2"));      // nothing of it left: said, not sent again
  await t.send();
  assert.equal(t.posts.length, 3);
  assert.deepEqual([t.S.pending.length, t.dropped.length], [0, 1]);
  assert.match(t.said.at(-1), /Not saved/);
});

test("the server is away for a while: the edits stay, in order, and are saved when it's back", async () => {
  const server = { c: base() };
  const t = sender(server, (ops, n) => { if (n <= 3) throw new TypeError("fetch failed"); return n === 4 ? { ok: false, status: 503, json: async () => null } : null; });
  t.add(move("n1", 1)); t.add(move("n1", 2));
  await t.send();
  assert.equal(server.c.notes.n1.x, 2);
  assert.deepEqual(t.waits, [1000, 2000, 4000, 8000]);
  assert.deepEqual([t.S.pending.length, t.dropped.length], [0, 0]);
  assert.match(t.said[0], /can't be reached/);
  assert.match(t.said.at(-1), /^Saved/);
});

test("signed out, then another account signed in: the edits stay, and go at once when the person comes back to the tab", async () => {
  const server = { c: base() };
  const answers = [[401, "You're signed out."], [404, "no artifact x"]];
  const t = sender(server, (ops, n) => answers[n - 1] && { ok: false, status: answers[n - 1][0], json: async () => ({ error: answers[n - 1][1] }) });
  t.add(move("n1", 1)); t.add(move("n1", 2));
  await t.send();
  assert.equal(server.c.notes.n1.x, 2);
  assert.deepEqual([t.S.pending.length, t.dropped.length, t.waits.length], [0, 0, 2]);
  assert.match(t.said[1], /can't be opened right now/);
});

test("an edit that went through, with its answer lost, isn't done twice: what an agent wrote since stays", async () => {
  const server = { c: base() };
  const t = sender(server, (ops, n, batch, t) => {
    if (n !== 1) return null;
    server.c = agent(applyEdits(server.c, ops).canvas, { op: "note.update", id: "n1", set: { text: "The agent's" } });
    t.through.add(batch);
    throw new TypeError("gone");
  });
  t.add({ op: "note.update", id: "n1", set: { text: "Mine" } });
  await t.send();
  assert.equal(server.c.notes.n1.text, "The agent's");
  assert.equal(t.S.server.notes.n1.text, "The agent's", "and shows");
  assert.deepEqual(t.dropped, []);
  assert.match(t.said.at(-1), /^Saved/);
});

test("an undo made while the server was away, of something an agent changed meanwhile: it says it couldn't", async () => {
  const c = base(), st = step(c, [{ op: "note.update", id: "n1", set: { text: "Mine" } }]), server = { c: st.after };
  const t = sender(server, (ops, n) => { if (n === 1) { server.c = agent(server.c, { op: "note.update", id: "n1", set: { text: "The agent's" } }); throw new TypeError("down"); } return null; });
  Object.assign(t.add(undoOp(st.inverse, st.ops)).meta, { undoing: true, kept: [] });
  await t.send();
  assert.equal(server.c.notes.n1.text, "The agent's");
  assert.equal(t.dropped.length, 1);
  assert.match(t.said.at(-1), /Couldn't undo/);      // and not that everything is saved
});

test("the server does a batch that is sent twice once", async () => {
  const s = await startServer();
  try {
    const call = async (method, p, b) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(b ? { body: JSON.stringify(b) } : {}) })).json();
    const { id } = await call("POST", "/api/artifacts", { type: "design", title: "Twice" });
    const url = `/api/artifacts/${id}/canvas/ops`;
    await call("POST", url, { ops: [{ op: "note.add", id: "n1", note: { text: "", x: 0, y: 0 } }] });
    const mine = { ops: [{ op: "note.update", id: "n1", set: { text: "Mine" } }], batch: "b123456789" };
    assert.ok(!(await call("POST", url, mine)).repeated);
    await call("POST", url, { ops: [{ op: "note.update", id: "n1", set: { text: "The agent's" } }] });
    assert.equal((await call("POST", url, mine)).repeated, true);
    assert.equal((await call("GET", `/api/artifacts/${id}/canvas`)).canvas.notes.n1.text, "The agent's");
  } finally { await s.stop(); }
});

test("a server that breaks on an edit every time, and saves others, is asked a few times; then it is said which edit, and the next ones go on", async () => {
  const server = { c: base() };
  const t = sender(server, (ops) => (ops[0].id === "n1" ? { ok: false, status: 500, json: async () => ({ error: "broke" }) } : null));
  t.add(move("n1")); t.add(move("n2"));
  await t.send();
  assert.ok(t.posts.length < 8);
  assert.equal(t.dropped.length, 1);
  assert.equal(server.c.notes.n2.x, 77);
  assert.match(t.said.find((x) => /^Not saved \(/.test(x)), /note/);
});

test("a server that breaks on everything loses nothing, however long it takes", async () => {
  const server = { c: base() };
  const t = sender(server, (ops, n) => (n < 40 ? { ok: false, status: 500, json: async () => ({ error: "broke" }) } : null));
  t.check = 500;
  t.add(move("n1")); t.add(move("n2"));
  await t.send();
  assert.deepEqual([server.c.notes.n1.x, server.c.notes.n2.x, t.dropped.length], [77, 77, 0]);
});

test("closing the page sends what has not gone, in a request that outlives it, and keeps it for the next visit", async () => {
  const kept = new Map(), storage = { get length() { return kept.size; }, key: (i) => [...kept.keys()][i], getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const S = { waiting: new Set(), server: base(), data: base(), pageId: "p1" }, sent = [], said = [];
  const make = (client, fetch) => createDesignSave({ S, id: "x", client, toast: (x) => { said.push(x); return { remove() {} }; }, read: async () => null, reload: async () => {}, commit() {}, queue: { fetch, storage, wait: () => 5 } });
  const one = make("one", async (_, o) => { sent.push({ ...JSON.parse(o.body), keepalive: o.keepalive }); throw new TypeError("down"); });
  one.Q.add([move("n1")], { files: [] }); one.Q.add([{ op: "board.add", file: "b.dc.html", entry: { x: 0, y: 0, w: 1, h: 1 }, html: "<p>x</p>" }], { files: ["b.dc.html"] });
  await new Promise((r) => setTimeout(r, 2));
  one.Q.leave(); one.Q.stop();
  assert.deepEqual([sent.at(-1).batches.map((b) => b.ops[0].op), sent.at(-1).keepalive], [["note.update", "board.add"], true]);
  const got = [], two = make("two", async (_, o) => { got.push(JSON.parse(o.body)); return new Response('{"rev":"r","seq":1}', { status: 200 }); });
  const back = await two.start();
  assert.deepEqual([back.saved, got.map((b) => b.batch)], [2, sent.at(-1).batches.map((b) => b.id)]);
  assert.equal(kept.size, 0);
});

test("a save that arrives late doesn't draw its artboard again, unless its frame was loaded meanwhile or wasn't in", async () => {
  const S = { waiting: new Set(), server: base(), data: base(), pageId: "p1" }, drawn = [];
  let line = false, asks = 1;
  const save = createDesignSave({ S, id: "x", client: "c", toast: () => ({ remove() {} }), read: async () => "<p>one</p>", reload: async () => {}, commit() {}, saved: (files) => drawn.push(files), asks: () => asks,
    queue: { wait: () => 5, fetch: async () => { if (!line) throw new TypeError("down"); return new Response('{"rev":"r","seq":1}', { status: 200 }); } } });
  const write = async (html, meanwhile = () => {}) => { line = false; drawn.length = 0; assert.ok((await save.writeBoard("a.dc.html", html, "h")).ok); meanwhile(); line = true; await save.Q.settled(); await new Promise((r) => setTimeout(r, 20)); return drawn.flat(); };
  assert.deepEqual(await write("<p>two</p>"), []);
  assert.deepEqual(await write("<p>three</p>", () => { asks = 2; }), ["a.dc.html"]);
  asks = NaN;
  assert.deepEqual(await write("<p>four</p>"), ["a.dc.html"]);
});

test("the words of an artboard that was selected can be typed in without a line; several selected aren't all read", async () => {
  const S = { waiting: new Set(), server: base(), data: base(), pageId: "p1" }, asked = [];
  let line = true;
  const save = createDesignSave({ S, id: "x", client: "c", toast: () => ({ remove() {} }), read: async (f) => { asked.push(f); if (!line) throw new Error("OpenRender can't be reached"); return `<p>${f}</p>`; }, reload: async () => {}, commit() {}, queue: { fetch: async () => { throw new TypeError("down"); } } });
  const pause = () => new Promise((r) => setTimeout(r, 350));
  save.selected(["b:a.dc.html", "b:b.dc.html"]); await pause();
  save.selected(["n:n1"]); await pause();
  save.selected(["b:b.dc.html"]); save.selected(["b:a.dc.html"]); await pause();
  save.selected([]); save.selected(["b:a.dc.html"]); await pause();
  assert.deepEqual(asked, ["a.dc.html"]);
  line = false;
  assert.equal(await save.boardText("a.dc.html"), "<p>a.dc.html</p>");
  await assert.rejects(save.boardText("b.dc.html"), /can't be reached/);
});

// ---------- what a separate read of it broke

test("a nudge after an agent moved the note is a step of its own: undo puts it back where the agent had it", () => {
  const nudge = (x) => [{ op: "note.update", id: "n1", set: { x } }];
  const c = base(), first = step(c, nudge(11)), moved = agent(first.after, { op: "note.update", id: "n1", set: { x: 500, y: 500 } });
  const second = step(moved, nudge(501));
  assert.equal(followsOn(first.ops, second.inverse), false);
  assert.equal(followsOn(first.ops, step(first.after, nudge(12)).inverse), true);
  // A run of 10, 60, 70 with the agent's 60 in between: undone, the agent's place stays.
  const a = step(c, nudge(60)), b = step(a.after, nudge(70)), run = undoOp([...b.inverse, ...a.inverse], [...a.ops, ...b.ops]);
  const now = agent(b.after, { op: "note.update", id: "n1", set: { x: 60 } });
  assert.throws(() => applyEdits(now, [run]), /changed since/);
});

test("undo of a page's move leaves an agent's later move of it alone; one with nobody in between goes back", () => {
  const c = normalize({ ...base(), pages: ["p1", "p2", "p3", "p4"].map((id) => ({ id, name: id })) });
  const st = step(c, [{ op: "page.move", id: "p4", at: 0 }]);
  assert.deepEqual(st.undo(st.after).canvas.pages, c.pages);
  const now = agent(st.after, { op: "page.move", id: "p4", at: 2 });
  assert.throws(() => st.undo(now), /changed since/);
});

test("undo of a move whose note was locked or deleted since leaves the arrow stuck to it as it is", () => {
  const c = base(), st = step(c, [{ op: "note.update", id: "n1", set: { x: 110 } }]);
  const locked = agent(st.after, { op: "note.update", id: "n1", set: { locked: true } });
  assert.throws(() => st.undo(locked), /changed since/);
  const both = step(c, [{ op: "note.update", id: "n1", set: { x: 110 } }, { op: "note.update", id: "n2", set: { x: 150 } }]);
  const now = agent(both.after, { op: "note.update", id: "n1", set: { locked: true } }), out = both.undo(now);
  assert.equal(out.canvas.notes.n2.x, 50);
  assert.deepEqual(out.canvas.notes.a1, now.notes.a1);
});

test("an agent's change to the free end of an arrow I added, or its page, keeps the arrow when I undo adding it", () => {
  const c = base(), st = step(c, [{ op: "note.add", id: "a9", note: { kind: "arrow", x: 20, y: 20, x2: 90, y2: 90, from: "n:n1", page: "p1" } }]);
  for (const set of [{ x2: 400 }, { to: "n:n2" }, { page: "p2" }]) {
    assert.throws(() => st.undo(agent(st.after, { op: "note.update", id: "a9", set })), /changed since/, JSON.stringify(set));
  }
  const carried = agent(st.after, { op: "note.update", id: "n1", set: { x: 60 } });
  assert.ok(!st.undo(carried).canvas.notes.a9, "carried along with its note it is as it was made");
});

test("a note comes back on the page being looked at when its own is gone, on the server as on the page", () => {
  const c = normalize({ ...base(), pages: ["p1", "p2", "p3"].map((id) => ({ id, name: id })) });
  const st = step(c, [{ op: "note.remove", id: "n2" }]), now = agent(st.after, { op: "page.remove", id: "p1", force: true });
  const op = undoOp(st.inverse, st.ops, "p3");
  for (const defaultPage of ["p3", "p2", undefined]) assert.equal(applyEdits(now, [op], { defaultPage }).canvas.notes.n2.page, "p3");
});

test("undo of a board's delete when an agent wrote a file of that name since: the board is back with the agent's file", () => {
  const c = base(), st = step(c, [{ op: "board.remove", file: "A.dc.html" }], { "A.dc.html": "<p>old</p>" });
  const out = st.undo(st.after, { hashOf: () => "another" });
  assert.ok(out.canvas.boards["A.dc.html"]);
  assert.equal(out.files.write.get("A.dc.html") ?? null, null);
  assert.deepEqual(out.kept, ["b:A.dc.html"]);
  assert.equal(st.undo(st.after, { hashOf: () => null }).files.write.get("A.dc.html"), "<p>old</p>");
});

test("undo of bring to front keeps a note that came in since where it is in the stack", () => {
  const c = base(), st = step(c, [{ op: "order.set", noteOrder: ["n2", "a1", "n1"] }]);
  const now = agent(st.after, { op: "note.add", id: "n5", note: { text: "", x: 0, y: 0, page: "p1" }, at: 0 });
  assert.deepEqual(st.undo(now).canvas.noteOrder, ["n5", "n1", "n2", "a1"]);
});

test("undo of a page's delete brings back notes its file never listed in the order", () => {
  const c = base();
  c.noteOrder = ["n1", "a1"];
  const inverse = invertOps(c, [{ op: "page.remove", id: "p1", force: true }], () => "<p></p>");
  const back = applyOps(applyOps(c, [{ op: "page.remove", id: "p1", force: true }]).canvas, inverse).canvas;
  assert.equal(back.notes.n2?.text, "Other");
});
