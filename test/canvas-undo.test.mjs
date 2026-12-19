// Undo and redo of a design's edits while an agent edits it too (viewer/canvas-undo.js): a step takes back what it did
// and nothing else, on the page and on the server, boards' files included.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { applyOps, invertOps, normalize, duplicatePageOps, BLANK_BOARD } from "../viewer/canvas-ops.js";
import { applyEdits, undoOp, withoutGone } from "../viewer/canvas-undo.js";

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

// send() is private to design.js, which starts a whole viewer when imported: its own text, run with what it reads.
// answer(ops, server): what the server does with a post, else null; the page's timers run at once.
function sender(server, answer) {
  const src = fs.readFileSync(new URL("../viewer/design.js", import.meta.url), "utf8");
  const from = src.indexOf("const postOps = "), to = src.indexOf("// Only what the step itself did is taken back");
  assert.ok(from > 0 && to > from);
  const S = { a: { id: "x" }, pending: [], waiting: new Set(), ackSeq: 0, server: base(), items: new Map(), pageId: "p1", sending: false };
  const t = { S, posts: [], said: [], dropped: [], waits: [], on: {}, typed: 0, kept: [] };
  const fetch = async (_, { body, keepalive }) => {
    const { ops } = JSON.parse(body);
    t.posts.push(ops);
    t.kept.push(keepalive);
    const other = await answer?.(ops, t.posts.length);
    if (other) return other;
    try { server.c = applyEdits(server.c, ops).canvas; return { ok: true, status: 200, json: async () => ({ seq: t.posts.length, rev: "r" }) }; }
    catch (e) { return { ok: false, status: 400, json: async () => ({ error: e.message }) }; }
  };
  const env = {
    S, fetch, withoutGone, applyEdits, CLIENT: "me", KEPT: "", keepHistory() {}, fire() {}, scheduleLive() {}, reloadFrame() {},
    toast: (text) => { t.said.push(text); return { remove() {} }; }, dropBatch: (b) => t.dropped.push(b), reloadData: async () => { S.server = server.c; },
    setTimeout: (f, ms) => { t.waits.push(ms); queueMicrotask(f); return 0; }, clearTimeout() {},
    addEventListener: (type, f) => { t.on[type] = f; }, E: { finishTyping: () => t.typed++ },
  };
  t.send = Function(...Object.keys(env), src.slice(from, to) + "\nreturn send;")(...Object.values(env));
  t.add = (...ops) => { const b = { ops, files: [], sent: false }; S.pending.push(b); return b; };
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

test("an edit that went through, with its answer lost, isn't done twice or called not saved", async () => {
  const server = { c: base() };
  const t = sender(server, (ops, n) => { if (n === 1) { server.c = applyEdits(server.c, ops).canvas; throw new TypeError("gone"); } return null; });
  t.add({ op: "note.add", id: "n9", note: { text: "New", x: 1, y: 1, page: "p1" } });
  t.add(move("n9", 5));
  await t.send();
  assert.equal(server.c.notes.n9.x, 5);
  assert.deepEqual(t.dropped, []);
  assert.ok(!t.said.some((x) => /^Not saved:/.test(x)));
});

test("a server that breaks on an edit every time is asked a few times, then it is said and the next ones go on", async () => {
  const server = { c: base() };
  const t = sender(server, (ops) => (ops[0].id === "n1" ? { ok: false, status: 500, json: async () => ({ error: "broke" }) } : null));
  t.add(move("n1")); t.add(move("n2"));
  await t.send();
  assert.equal(t.posts.length, 7);
  assert.equal(t.dropped.length, 1);
  assert.equal(server.c.notes.n2.x, 77);
});

test("closing the page writes the words being typed and sends what has not gone, in requests that outlive it", () => {
  const server = { c: base() }, t = sender(server);
  t.add(move("n1")).sent = true;      // on its way already
  t.add(move("n2"));
  t.on.pagehide();
  assert.equal(t.typed, 1);
  assert.deepEqual([t.posts.map((o) => o[0].id), t.kept], [["n2"], [true]]);
  let asked = 0;
  t.on.beforeunload({ preventDefault: () => asked++ });
  assert.equal(asked, 1);
});
