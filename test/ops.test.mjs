// Canvas edits as operations: each op, all-or-nothing batches, locks, read-only canvases, one event per batch,
// undo by inverse ops, and a person and an agent editing at once.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";
import { applyOps, invertOps, OpError, BLANK_BOARD } from "../viewer/canvas-ops.js";

let S;
before(async () => { S = await startServer(); });
after(async () => { await S.stop(); });

async function call(method, p, body) {
  const res = await fetch(S.url + p, {
    method, headers: body == null ? {} : { "content-type": "application/json" },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

const ops = (id, list, extra = {}) => call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: list, ...extra });
const canvas = async (id) => (await call("GET", `/api/artifacts/${id}/canvas`)).json.canvas;
const design = async () => (await call("POST", "/api/artifacts", { type: "design" })).json.id;
const disk = (id, rel) => path.join(S.dataDir, "artifacts", id, rel);

test("every op, through the endpoint", async () => {
  const id = await design();
  let r = await ops(id, [
    { op: "note.add", id: "s1", note: { x: 10, y: 20, w: 240, size: 16, text: "Hello" } },
    { op: "note.add", note: { kind: "title1", x: 0, y: -100, size: 28, w: 240, bold: false, text: "Title" } },
    { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home" }, html: "<x-dc>Home</x-dc>" },
    { op: "board.add", file: "Artboard-ab12.dc.html", entry: { x: 500, y: 0, w: 200, h: 200, title: "Artboard 1", handmade: true } },
    { op: "page.add", page: { name: "Second" } },
  ]);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.results[0].id, "s1");
  assert.match(r.json.results[1].id, /^n[1-9A-Za-z]{10}$/);
  const p2 = r.json.results[4].id;
  assert.match(p2, /^pg[1-9A-Za-z]{6}$/, "a new page gets a random id, not p<count+1>");
  assert.equal(r.json.seq, 1);
  let c = await canvas(id);
  assert.deepEqual(c.notes.s1, { x: 10, y: 20, w: 240, size: 16, text: "Hello", page: "p1" });
  assert.deepEqual(c.order, ["Home.dc.html", "Artboard-ab12.dc.html"]);
  assert.deepEqual(c.pages.map((p) => p.name), ["Page 1", "Second"]);
  assert.equal(fs.readFileSync(disk(id, "project/Home.dc.html"), "utf8"), "<x-dc>Home</x-dc>");
  assert.equal(fs.readFileSync(disk(id, "project/Artboard-ab12.dc.html"), "utf8"), BLANK_BOARD, "a board without html gets the blank file");

  r = await ops(id, [
    { op: "note.update", id: "s1", set: { text: "Changed", fill: "blue", size: null } },
    { op: "board.update", file: "Home.dc.html", set: { x: 40, title: "Start", page: p2 } },
    { op: "board.html", file: "Home.dc.html", html: "<x-dc>New</x-dc>" },
    { op: "page.update", id: p2, set: { name: "  Two  " } },
    { op: "order.set", order: ["Artboard-ab12.dc.html", "nope.dc.html"], noteOrder: ["s1"] },
  ]);
  assert.equal(r.status, 200, r.text);
  c = await canvas(id);
  assert.deepEqual(c.notes.s1, { x: 10, y: 20, w: 240, text: "Changed", page: "p1", fill: "blue" });
  assert.deepEqual([c.boards["Home.dc.html"].x, c.boards["Home.dc.html"].title, c.boards["Home.dc.html"].page], [40, "Start", p2]);
  assert.equal(fs.readFileSync(disk(id, "project/Home.dc.html"), "utf8"), "<x-dc>New</x-dc>");
  assert.equal(c.pages[1].name, "Two");
  assert.deepEqual(c.order, ["Artboard-ab12.dc.html", "Home.dc.html"], "names not there are skipped, the rest keep their place");
  assert.equal(c.noteOrder[0], "s1");

  r = await ops(id, [{ op: "note.remove", id: "s1" }, { op: "board.remove", file: "Artboard-ab12.dc.html" }]);
  assert.equal(r.status, 200, r.text);
  c = await canvas(id);
  assert.ok(!c.notes.s1 && !c.noteOrder.includes("s1"));
  assert.ok(!c.boards["Artboard-ab12.dc.html"] && !c.order.includes("Artboard-ab12.dc.html"));
  assert.ok(!fs.existsSync(disk(id, "project/Artboard-ab12.dc.html")), "board.remove removes the file");

  // page.remove: refused while the page holds things, unless force.
  r = await ops(id, [{ op: "page.remove", id: p2 }]);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /holds 1 board and 0 notes; pass force: true/);
  r = await ops(id, [{ op: "page.remove", id: p2, force: true }]);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.results[0].removed, 1);
  c = await canvas(id);
  assert.deepEqual(c.pages.map((p) => p.id), ["p1"]);
  assert.ok(!c.boards["Home.dc.html"]);
  assert.ok(!fs.existsSync(disk(id, "project/Home.dc.html")));
  assert.match((await ops(id, [{ op: "page.remove", id: "p1" }])).json.error, /at least one page/);
});

test("a bad op refuses the whole batch, and nothing is written", async () => {
  const id = await design();
  await ops(id, [{ op: "note.add", id: "a", note: { x: 0, y: 0, text: "A" } }]);
  const before = fs.readFileSync(disk(id, "project/canvas.json"), "utf8");
  const bad = [
    [{ op: "note.add", id: "b", note: { x: 0, y: 0, text: "B" } }, { op: "note.update", id: "missing", set: { x: 1 } }],
    [{ op: "board.add", file: "../evil.dc.html", entry: { x: 0, y: 0, w: 1, h: 1 } }],
    [{ op: "board.add", file: "Ok.dc.html", entry: { x: 0, y: 0, w: 0, h: 1 } }],
    [{ op: "note.add", note: { x: "1", y: 0, text: "x" } }],
    [{ op: "note.add", note: { kind: "star", x: 0, y: 0 } }],
    [{ op: "note.add", note: { x: 0, y: 0, text: "x", page: "p9" } }],
    [{ op: "note.add", id: "a", note: { x: 0, y: 0, text: "dup" } }],
    [{ op: "note.update", id: "a", set: { kind: "rect" } }],
    [{ op: "note.update", id: "a", set: JSON.parse("{\"__proto__\": {\"x\": 1}}") }],
    [{ op: "order.set", noteOrder: ["a", "a"] }],
    [{ op: "page.add", page: { name: " " } }],
    [{ op: "teleport" }],
    [],
  ];
  for (const list of bad) {
    const r = await ops(id, list);
    assert.equal(r.status, 400, JSON.stringify(list));
    assert.ok(typeof r.json.error === "string" && r.json.error.length > 5);
  }
  assert.equal((await call("POST", `/api/artifacts/${id}/canvas/ops`, { nope: 1 })).status, 400);
  assert.equal(fs.readFileSync(disk(id, "project/canvas.json"), "utf8"), before, "canvas.json untouched");
  assert.ok(!fs.existsSync(disk(id, "project/Ok.dc.html")));
});

test("locked boards and notes can't move, resize or go, but can be unlocked", async () => {
  const id = await design();
  await ops(id, [
    { op: "note.add", id: "k", note: { x: 0, y: 0, text: "Keep", locked: true } },
    { op: "board.add", file: "B.dc.html", entry: { x: 0, y: 0, w: 100, h: 100, locked: true } },
  ]);
  for (const op of [
    { op: "note.update", id: "k", set: { x: 5 } },
    { op: "note.update", id: "k", set: { w: 300, locked: false } },
    { op: "note.remove", id: "k" },
    { op: "board.update", file: "B.dc.html", set: { w: 50 } },
    { op: "board.update", file: "B.dc.html", set: { page: "p1" } },
    { op: "board.remove", file: "B.dc.html" },
  ]) {
    const r = await ops(id, [op]);
    assert.equal(r.status, 400, JSON.stringify(op));
    assert.match(r.json.error, /locked/);
  }
  assert.equal((await ops(id, [{ op: "note.update", id: "k", set: { text: "Still here", fill: "pink" } }])).status, 200, "text and colour may change");
  assert.equal((await ops(id, [{ op: "note.update", id: "k", set: { locked: null } }, { op: "note.update", id: "k", set: { x: 9 } }])).status, 200);
  assert.equal((await ops(id, [{ op: "board.update", file: "B.dc.html", set: { locked: false } }, { op: "board.remove", file: "B.dc.html" }])).status, 200);
  const c = await canvas(id);
  assert.equal(c.notes.k.x, 9);
  assert.equal(c.notes.k.text, "Still here");
  assert.ok(!("locked" in c.notes.k));
});

test("read-only canvases refuse ops with 403; other types and unknown ids too", async () => {
  const r = await ops("demo", [{ op: "note.add", note: { x: 0, y: 0, text: "x" } }]);
  assert.equal(r.status, 403);
  assert.match(r.json.error, /read-only/);
  assert.equal((await call("GET", "/api/artifacts/demo/canvas")).json.canvas.title, "Demo canvas", "read-only canvases can be read");
  const wb = (await call("POST", "/api/artifacts", { type: "whiteboard" })).json.id;
  assert.equal((await ops(wb, [{ op: "page.add", page: { name: "x" } }])).status, 400);
  assert.equal((await ops("nope", [{ op: "page.add", page: { name: "x" } }])).status, 404);
  assert.equal((await call("GET", `/api/artifacts/${wb}/canvas/ops`)).status, 405);
});

test("one changed event per batch, with the editor's client id and the board files", async () => {
  const id = await design();
  await new Promise((r) => setTimeout(r, 300));
  const sub = await collectEvents(S.url, (ev) => ev.filter((e) => e.id === id).length >= 1, 1500);
  await new Promise((r) => setTimeout(r, 100));
  const r = await ops(id, [
    { op: "board.add", file: "One.dc.html", entry: { x: 0, y: 0, w: 10, h: 10 }, html: "<x-dc>1</x-dc>" },
    { op: "note.add", note: { x: 0, y: 0, text: "x" } },
    { op: "note.add", note: { x: 0, y: 0, text: "y" } },
  ], { client: "tab-1", base: "000000000000" });
  assert.equal(r.json.stale, true, "base differs from what was on disk");
  await new Promise((res) => setTimeout(res, 600));    // any stray watcher events would land by now
  const events = (await sub.events).filter((e) => e.id === id);
  assert.equal(events.length, 1, JSON.stringify(events));
  assert.deepEqual(events[0], { type: "changed", id, path: "project/canvas.json", rev: r.json.rev, seq: r.json.seq, files: ["project/One.dc.html"], client: "tab-1" });
});

test("a person and an agent editing at once: both edits land", async () => {
  const id = await design();
  await ops(id, [{ op: "note.add", id: "mine", note: { x: 0, y: 0, text: "Person" } }]);
  // Fifty moves from the browser and fifty notes from an agent, all in flight together.
  const person = Array.from({ length: 50 }, (_, i) => ops(id, [{ op: "note.update", id: "mine", set: { x: i + 1 } }], { client: "tab" }));
  const agent = Array.from({ length: 50 }, (_, i) => ops(id, [{ op: "note.add", id: `agent${i}`, note: { x: 0, y: 100 + i, text: `Agent ${i}` } }], { client: "mcp" }));
  const all = await Promise.all([...person, ...agent]);
  assert.ok(all.every((r) => r.status === 200));
  const c = await canvas(id);
  assert.equal(Object.keys(c.notes).length, 51, "no agent note lost");
  assert.ok(c.notes.mine.x >= 1 && c.notes.mine.text === "Person", "the person's note kept");
  assert.deepEqual(all.map((r) => r.json.seq).sort((a, b) => a - b), Array.from({ length: 100 }, (_, i) => i + 2), "one write after the other");
});

test("board backgrounds are read from the files; files revalidate, images are kept", async () => {
  const id = await design();
  await ops(id, [
    { op: "board.add", file: "Blank.dc.html", entry: { x: 0, y: 0, w: 10, h: 10 } },
    { op: "board.add", file: "Dark.dc.html", entry: { x: 0, y: 0, w: 10, h: 10 }, html: '<x-dc><helmet><style>body{margin:0}</style></helmet><div style="width:390px;background:#101820">x</div></x-dc>' },
    { op: "board.add", file: "Fancy.dc.html", entry: { x: 0, y: 0, w: 10, h: 10 }, html: '<x-dc><div style="background:linear-gradient(red,blue)">x</div></x-dc>' },
  ]);
  assert.deepEqual((await call("GET", `/api/artifacts/${id}/canvas/backgrounds`)).json, { "Blank.dc.html": "#fff", "Dark.dc.html": "#101820" });
  const first = await fetch(`${S.url}/a/${id}/files/project/Dark.dc.html`);
  const etag = first.headers.get("etag");
  assert.ok(etag);
  assert.equal(first.headers.get("cache-control"), "no-cache");
  assert.equal((await fetch(`${S.url}/a/${id}/files/project/Dark.dc.html`, { headers: { "if-none-match": etag } })).status, 304);
  assert.match((await fetch(`${S.url}/_blob/abc123`)).headers.get("cache-control"), /immutable/);
});

test("applyOps leaves its input alone; invertOps undoes each op", () => {
  const base = {
    pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }],
    boards: { "A.dc.html": { page: "p1", x: 0, y: 0, w: 10, h: 10 }, "B.dc.html": { page: "p2", x: 0, y: 0, w: 10, h: 10 } },
    order: ["A.dc.html", "B.dc.html"],
    notes: { n1: { page: "p1", x: 1, y: 1, text: "a" }, n2: { page: "p2", x: 2, y: 2, text: "b" }, n3: { page: "p1", x: 3, y: 3, text: "c" } },
    noteOrder: ["n1", "n2", "n3"],
  };
  const frozen = JSON.stringify(base);
  const html = { "A.dc.html": "<a>", "B.dc.html": "<b>" };
  const cases = [
    [{ op: "note.add", id: "n9", note: { x: 0, y: 0, text: "new" } }],
    [{ op: "note.update", id: "n1", set: { x: 50, fill: "pink" } }],
    [{ op: "note.remove", id: "n1" }],
    [{ op: "board.add", file: "C.dc.html", entry: { x: 0, y: 0, w: 5, h: 5 } }],
    [{ op: "board.update", file: "A.dc.html", set: { x: 99, title: "A!" } }],
    [{ op: "board.remove", file: "A.dc.html" }],
    [{ op: "page.add", page: { id: "p3", name: "Three" } }],
    [{ op: "page.update", id: "p2", set: { name: "Deux" } }],
    [{ op: "page.remove", id: "p2", force: true }],
    [{ op: "order.set", order: ["B.dc.html"], noteOrder: ["n3", "n1"] }],
    [{ op: "note.update", id: "n1", set: { x: 5 } }, { op: "note.update", id: "n1", set: { x: 6 } }, { op: "note.remove", id: "n3" }],
  ];
  for (const list of cases) {
    const inv = invertOps(base, list, (f) => html[f]);
    const after = applyOps(base, list).canvas;
    const back = applyOps(after, inv).canvas;
    assert.deepEqual(back, applyOps(base, [{ op: "order.set", order: [] }]).canvas, JSON.stringify(list));
    if (list[0].op === "board.remove") assert.equal(inv[0].html, "<a>");
  }
  assert.equal(JSON.stringify(base), frozen);
  assert.throws(() => applyOps(base, [{ op: "note.remove", id: "zz" }]), OpError);
});

test("changedBy: the pages an undo touched and what is still there, for one that moved a board off the page", async () => {
  const { changedBy, applyOps } = await import("../viewer/canvas-ops.js");
  const c0 = {
    pages: [{ id: "a", name: "A" }, { id: "b", name: "B" }], order: ["x.dc.html"], noteOrder: ["n1"],
    boards: { "x.dc.html": { page: "b", x: 0, y: 0, w: 10, h: 10 } }, notes: { n1: { page: "a", kind: "sticky", x: 0, y: 0, text: "hi" } },
  };
  // The undo of "Move to page": the board goes back from b to a.
  const ops = [{ op: "board.update", file: "x.dc.html", set: { page: "a" } }];
  const c1 = applyOps(c0, ops).canvas;
  assert.deepEqual(changedBy(ops, c0, c1), { pages: ["a"], keys: ["b:x.dc.html"] });
  // A removed note: its page, no key.
  const rm = [{ op: "note.remove", id: "n1" }];
  const c2 = applyOps(c0, rm).canvas;
  assert.deepEqual(changedBy(rm, c0, c2), { pages: ["a"], keys: [] });
  // A page brought back.
  assert.deepEqual(changedBy([{ op: "page.update", id: "b", set: { name: "Bee" } }], c0, c0).pages, ["b"]);
});

test("groups: boards and notes take a group name (text) and lose it with null", () => {
  const c0 = {
    pages: [{ id: "a", name: "A" }], order: ["x.dc.html"], noteOrder: ["n1"],
    boards: { "x.dc.html": { page: "a", x: 0, y: 0, w: 10, h: 10 } }, notes: { n1: { page: "a", x: 0, y: 0, text: "hi" } },
  };
  const c1 = applyOps(c0, [
    { op: "board.update", file: "x.dc.html", set: { group: "g1" } },
    { op: "note.update", id: "n1", set: { group: "g1" } },
  ]).canvas;
  assert.equal(c1.boards["x.dc.html"].group, "g1");
  assert.equal(c1.notes.n1.group, "g1");
  const c2 = applyOps(c1, [{ op: "note.update", id: "n1", set: { group: null } }]).canvas;
  assert.equal("group" in c2.notes.n1, false);
  assert.throws(() => applyOps(c0, [{ op: "note.update", id: "n1", set: { group: 3 } }]), /group must be text/);
  // A locked note can still be grouped: a group is not its place or size.
  const locked = applyOps(c0, [{ op: "note.update", id: "n1", set: { locked: true } }]).canvas;
  assert.equal(applyOps(locked, [{ op: "note.update", id: "n1", set: { group: "g2" } }]).canvas.notes.n1.group, "g2");
});

test("space out: the first and last stay, the gaps between become equal", async () => {
  const { distributeMoves } = await import("../viewer/board-edits.js");
  const items = [
    { k: "c", b: { x: 300, y: 0, w: 100, h: 10 } },
    { k: "a", b: { x: 0, y: 0, w: 100, h: 10 } },
    { k: "b", b: { x: 120, y: 0, w: 50, h: 10 } },
    { k: "d", b: { x: 600, y: 0, w: 100, h: 10 } },
  ];
  // span 0..700, sizes 350, gaps (700 - 350) / 3 = 116.67: b at 216.67 → 217, c at 216.67+50+116.67 = 383.33 → 383.
  assert.deepEqual(distributeMoves(items, "x"), [{ k: "b", d: 97 }, { k: "c", d: 83 }]);
  assert.deepEqual(distributeMoves(items.slice(0, 2), "x"), [], "two things have nothing to space out");
  assert.deepEqual(distributeMoves(items, "y"), [], "already level: nothing moves down");
});

test("space out: the widest reaching furthest stays last, and nothing jumps past its neighbour", async () => {
  const { distributeMoves } = await import("../viewer/board-edits.js");
  const items = [
    { k: "a", b: { x: 0, y: 0, w: 100, h: 10 } },
    { k: "wide", b: { x: 300, y: 0, w: 400, h: 10 } },
    { k: "c", b: { x: 200, y: 0, w: 100, h: 10 } },
  ];
  // span 0..700, sizes 600, gap 50: c goes to 150, the wide one stays.
  assert.deepEqual(distributeMoves(items, "x"), [{ k: "c", d: -50 }]);
});

test("space out: a banner across the rest leaves them where they are", async () => {
  const { distributeMoves } = await import("../viewer/board-edits.js");
  const items = [
    { k: "banner", b: { x: 0, y: 0, w: 1000, h: 10 } },
    { k: "a", b: { x: 100, y: 0, w: 100, h: 10 } },
    { k: "b", b: { x: 400, y: 0, w: 100, h: 10 } },
    { k: "c", b: { x: 700, y: 0, w: 100, h: 10 } },
  ];
  assert.deepEqual(distributeMoves(items, "x"), []);
  // Level with the first one's left edge (right after Align left): still nothing piles up.
  const level = items.map((x) => (x.k === "a" ? { ...x, b: { ...x.b, x: 0 } } : x));
  assert.deepEqual(distributeMoves(level, "x"), []);
});

test("a page added without an id gets a random one, so undoing a page's delete doesn't find its id taken", () => {
  const base = { pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }, { id: "p3", name: "Three" }], boards: {}, order: [], notes: {}, noteOrder: [] };
  const del = [{ op: "page.remove", id: "p3" }];
  const undo = invertOps(base, del, () => "");
  let c = applyOps(base, del).canvas;
  // An agent adds a page meanwhile (add_page names no id): it must not be p3 again.
  const r = applyOps(c, [{ op: "page.add", page: { name: "Agent's" } }]);
  assert.match(r.results[0].id, /^pg[1-9A-Za-z]{6}$/);
  c = applyOps(r.canvas, undo).canvas;
  assert.deepEqual(c.pages.map((p) => p.id), ["p1", "p2", "p3", r.results[0].id]);
});
