// Whiteboard edits as operations: each op, all-or-nothing batches, connectors and sections that hang on items,
// locks, read-only and wrong types, one event per batch, undo by inverse ops, v1 files, and the geometry the
// page and the agent tools share.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { applyBoardOps, invertBoardOps, normalize, emptyBoard, tableGrid } from "../viewer/board-ops.js";
import { route, autoSides, flow, freeSpot, roundedPath, elbow } from "../viewer/board-geom.js";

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
const ops = (id, list, extra = {}) => call("POST", `/api/artifacts/${id}/board/ops`, { ops: list, ...extra });
const board = async (id) => (await call("GET", `/api/artifacts/${id}/board`)).json.board;
const whiteboard = async () => (await call("POST", "/api/artifacts", { type: "whiteboard" })).json.id;

test("a new whiteboard is v2 with one page; a v1 file reads as v2", async () => {
  const id = await whiteboard();
  const raw = JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "whiteboard.json"), "utf8"));
  assert.deepEqual(raw, emptyBoard());
  fs.writeFileSync(path.join(S.dataDir, "artifacts", id, "whiteboard.json"), JSON.stringify({ v: 1, items: [{ id: "old", kind: "sticky", x: 1, y: 2, w: 180, h: 180, text: "Kept" }] }));
  const b = await board(id);
  assert.equal(b.v, 2);
  assert.deepEqual(b.pages, [{ id: "p1", name: "Page 1" }]);
  assert.deepEqual(b.items.old, { kind: "sticky", x: 1, y: 2, w: 180, h: 180, text: "Kept" });
  assert.deepEqual(b.order, ["old"]);
  // The first edit writes it as v2.
  assert.equal((await ops(id, [{ op: "item.update", id: "old", set: { text: "Still here" } }])).status, 200);
  const disk = JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "whiteboard.json"), "utf8"));
  assert.equal(disk.v, 2);
  assert.equal(disk.items.old.text, "Still here");
});

test("every op, through the endpoint", async () => {
  const id = await whiteboard();
  let r = await ops(id, [
    { op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Idea", fill: "yellow", author: "Ravi", rot: -1 } },
    { op: "item.add", id: "b1", item: { kind: "shape", shape: "diamond", x: 300, y: 0, w: 180, h: 120, text: "Yes?" } },
    { op: "item.add", id: "sec", item: { kind: "section", x: -40, y: -60, w: 600, h: 400, title: "Ideas" } },
    { op: "item.add", id: "c1", item: { kind: "connector", from: { item: "s1", side: "right" }, to: { item: "b1" }, label: "then" } },
    { op: "item.add", item: { kind: "text", x: 0, y: -200, w: 300, text: "Title", size: 48, bold: true } },
    { op: "item.add", item: { kind: "stroke", x: 10, y: 10, w: 50, h: 20, d: "M0 0 L50 20", tool: "marker", color: "#2f6fe0", width: 6 } },
    { op: "item.add", item: { kind: "sticker", x: 150, y: 150, size: 48, name: "thumbs-up" } },
    { op: "item.add", item: { kind: "image", x: 600, y: 0, w: 200, h: 100, src: "assets/abc.png" } },
    { op: "page.add", page: { name: "Second" } },
  ]);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.results[0].id, "s1");
  assert.match(r.json.results[4].id, /^i[1-9A-Za-z]{10}$/);
  const p2 = r.json.results[8].id;
  assert.match(p2, /^pg[1-9A-Za-z]{6}$/, "not the next number: a removed page's id never comes back");
  let b = await board(id);
  assert.equal(b.items.s1.page, "p1");
  assert.equal(b.order[0], "sec", "a section goes to the bottom");
  assert.equal(b.order[b.order.length - 1], r.json.results[7].id, "the rest go on top");

  r = await ops(id, [
    { op: "item.update", id: "s1", set: { parent: "sec", text: "Changed", rot: null } },
    { op: "item.update", id: "b1", set: { parent: "sec" } },
    { op: "page.update", id: p2, set: { name: "  Two  " } },
    { op: "order.set", order: ["c1", "nope", "s1"] },
    { op: "group", ids: ["s1", "b1"], group: "g1" },
  ]);
  assert.equal(r.status, 200, r.text);
  b = await board(id);
  assert.equal(b.items.s1.text, "Changed");
  assert.ok(!("rot" in b.items.s1));
  assert.equal(b.pages[1].name, "Two");
  assert.deepEqual(b.order.slice(0, 2), ["c1", "s1"]);
  assert.equal(b.items.b1.group, "g1");
  r = await ops(id, [{ op: "ungroup", ids: ["s1"] }]);
  assert.equal(r.status, 200, r.text);
  b = await board(id);
  assert.ok(!b.items.s1.group && !b.items.b1.group, "ungroup takes the whole group apart");

  // Removing an item takes its connectors with it and frees its children.
  r = await ops(id, [{ op: "item.remove", id: "sec" }, { op: "item.remove", id: "b1" }]);
  assert.equal(r.status, 200, r.text);
  b = await board(id);
  assert.ok(!b.items.sec && !b.items.b1 && !b.items.c1, "the connector to b1 went too");
  assert.ok(!("parent" in b.items.s1), "the sticky stays, out of the section");
  assert.ok(!b.order.includes("c1"));

  // page.remove: refused while the page holds items, unless force.
  await ops(id, [{ op: "item.add", id: "on2", item: { kind: "sticky", page: p2, x: 0, y: 0, w: 180, h: 180, text: "" } }]);
  r = await ops(id, [{ op: "page.remove", id: p2 }]);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /holds 1 item; pass force: true/);
  r = await ops(id, [{ op: "page.remove", id: p2, force: true }]);
  assert.equal(r.status, 200, r.text);
  assert.ok(!(await board(id)).items.on2);
});

test("a bad op refuses the whole batch, and nothing is written", async () => {
  const id = await whiteboard();
  const file = path.join(S.dataDir, "artifacts", id, "whiteboard.json");
  const before = fs.readFileSync(file, "utf8");
  const bad = [
    [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "ok" } }, { op: "item.add", item: { kind: "blob", x: 0, y: 0 } }],
    [{ op: "item.add", item: { kind: "shape", shape: "star", x: 0, y: 0, w: 10, h: 10 } }],
    [{ op: "item.add", item: { kind: "connector", from: { item: "nope" }, to: { x: 0, y: 0 } } }],
    [{ op: "item.add", item: { kind: "connector", from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, route: "curvy" } }],
    [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "x", parent: "nope" } }],
    [{ op: "item.add", item: { kind: "image", x: 0, y: 0, w: 10, h: 10, src: "../secret.png" } }],
    [{ op: "item.update", id: "nope", set: { x: 1 } }],
    [{ op: "page.remove", id: "p1" }],
    [{ op: "group", ids: ["only-one"] }],
    [{ op: "teleport" }],
  ];
  for (const list of bad) {
    const r = await ops(id, list);
    assert.equal(r.status, 400, JSON.stringify(list));
    assert.match(r.json.error, /^op \d+ \(/);
  }
  assert.equal(fs.readFileSync(file, "utf8"), before);
  assert.equal((await call("POST", `/api/artifacts/${id}/board/ops`, { ops: "x" })).status, 400);
});

test("locked items can't move, resize or go, but can be unlocked", async () => {
  const id = await whiteboard();
  await ops(id, [{ op: "item.add", id: "l", item: { kind: "shape", shape: "rect", x: 0, y: 0, w: 100, h: 50, locked: true } }]);
  assert.equal((await ops(id, [{ op: "item.update", id: "l", set: { x: 5 } }])).status, 400);
  assert.equal((await ops(id, [{ op: "item.remove", id: "l" }])).status, 400);
  assert.equal((await ops(id, [{ op: "item.update", id: "l", set: { text: "Words" } }])).status, 200, "text may change");
  assert.equal((await ops(id, [{ op: "item.update", id: "l", set: { locked: null } }, { op: "item.update", id: "l", set: { x: 5 } }])).status, 200);
});

test("read-only canvases refuse with 403; designs and unknown ids too", async () => {
  assert.equal((await ops("demo", [{ op: "page.add", page: { name: "x" } }])).status, 403);
  const d = (await call("POST", "/api/artifacts", { type: "design" })).json.id;
  const r = await ops(d, [{ op: "page.add", page: { name: "x" } }]);
  assert.equal(r.status, 400);
  assert.match(r.json.error, /is a design/);
  assert.equal((await call("GET", `/api/artifacts/${d}/board`)).status, 400);
  assert.equal((await ops("nope", [{ op: "page.add", page: { name: "x" } }])).status, 404);
  const id = await whiteboard();
  assert.equal((await call("GET", `/api/artifacts/${id}/board/ops`)).status, 405);
});

test("one changed event per batch, with the editor's client id", async () => {
  const id = await whiteboard();
  await new Promise((r) => setTimeout(r, 300));
  const sub = await collectEvents(S.url, (ev) => ev.filter((e) => e.id === id && e.type === "changed").length >= 2, 1200);
  await new Promise((r) => setTimeout(r, 100));
  const r = await ops(id, [
    { op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "a" } },
    { op: "item.add", item: { kind: "sticky", x: 200, y: 0, w: 180, h: 180, text: "b" } },
  ], { client: "tab-1" });
  const events = (await sub.events).filter((e) => e.id === id && e.type === "changed");
  assert.equal(events.length, 1, JSON.stringify(events));
  assert.equal(events[0].path, "whiteboard.json");
  assert.equal(events[0].client, "tab-1");
  assert.equal(events[0].rev, r.json.rev);
  assert.ok(events[0].seq >= 1);
});

test("a person and an agent editing at once: both edits land", async () => {
  const id = await whiteboard();
  const a = Array.from({ length: 20 }, (_, i) => ops(id, [{ op: "item.add", id: `p${i}`, item: { kind: "sticky", x: i * 200, y: 0, w: 180, h: 180, text: `person ${i}` } }], { client: "tab" }));
  const b = Array.from({ length: 20 }, (_, i) => ops(id, [{ op: "item.add", id: `a${i}`, item: { kind: "shape", shape: "rect", x: i * 200, y: 300, w: 180, h: 80, text: `agent ${i}` } }], { client: "mcp" }));
  for (const r of await Promise.all([...a, ...b])) assert.equal(r.status, 200, r.text);
  assert.equal(Object.keys((await board(id)).items).length, 40);
});

test("invertBoardOps undoes each op, cascades included", () => {
  const start = applyBoardOps(emptyBoard(), [
    { op: "item.add", id: "a", item: { kind: "shape", shape: "rect", x: 0, y: 0, w: 100, h: 50 } },
    { op: "item.add", id: "b", item: { kind: "shape", shape: "ellipse", x: 300, y: 0, w: 100, h: 50 } },
    { op: "item.add", id: "sec", item: { kind: "section", x: -50, y: -50, w: 600, h: 300 } },
    { op: "item.add", id: "c", item: { kind: "connector", from: { item: "a" }, to: { item: "b" } } },
    { op: "item.update", id: "a", set: { parent: "sec" } },
    { op: "page.add", page: { id: "two", name: "Two" } },
    { op: "item.add", id: "t", item: { kind: "text", page: "two", x: 0, y: 0, text: "x" } },
  ]).board;
  const cases = [
    [{ op: "item.remove", id: "a" }],
    [{ op: "item.remove", id: "sec" }],
    [{ op: "item.update", id: "b", set: { x: 40, text: "B", fill: null } }],
    [{ op: "item.add", id: "st", item: { kind: "sticker", x: 0, y: 0, name: "heart" } }],
    [{ op: "page.remove", id: "two", force: true }],
    [{ op: "page.update", id: "two", set: { name: "2" } }],
    [{ op: "order.set", order: ["c", "a"] }],
    [{ op: "group", ids: ["a", "b"], group: "g" }],
    [{ op: "item.remove", id: "c" }, { op: "item.remove", id: "b" }],
  ];
  for (const list of cases) {
    const inv = invertBoardOps(start, list);
    const done = applyBoardOps(start, list).board;
    const back = applyBoardOps(done, inv).board;
    assert.deepEqual(back, start, JSON.stringify(list));
  }
  const g = applyBoardOps(start, [{ op: "group", ids: ["a", "b"], group: "g" }]).board;
  const ug = [{ op: "ungroup", group: "g" }];
  assert.deepEqual(applyBoardOps(applyBoardOps(g, ug).board, invertBoardOps(g, ug)).board, g);
  assert.equal(normalize(start), normalize(start), "normalize returns its input when it is already v2");
});

test("geometry: sides, elbow routes that avoid both boxes, flow layout, free spots", () => {
  const boxes = { a: { x: 0, y: 0, w: 100, h: 60 }, b: { x: 300, y: 200, w: 100, h: 60 } };
  assert.deepEqual(autoSides(boxes.a, boxes.b), ["right", "left"]);
  assert.deepEqual(autoSides(boxes.a, { x: 0, y: 200, w: 100, h: 60 }), ["bottom", "top"]);
  const pts = route({ from: { item: "a" }, to: { item: "b" } }, (id) => boxes[id]);
  assert.deepEqual(pts[0], { x: 100, y: 30 });
  assert.deepEqual(pts[pts.length - 1], { x: 300, y: 230 });
  for (let i = 1; i < pts.length; i++) assert.ok(pts[i].x === pts[i - 1].x || pts[i].y === pts[i - 1].y, "right angles only");
  // Leaving from the left side toward a box on the right must go round, not back through the box.
  const round = route({ from: { item: "a", side: "left" }, to: { item: "b", side: "left" } }, (id) => boxes[id]);
  for (let i = 1; i < round.length; i++) {
    const [p, q] = [round[i - 1], round[i]];
    const inside = Math.max(p.x, q.x) > 0.5 && Math.min(p.x, q.x) < 99.5 && Math.max(p.y, q.y) > 0.5 && Math.min(p.y, q.y) < 59.5;
    assert.ok(!inside, `segment ${i} runs through the box: ${JSON.stringify(round)}`);
  }
  assert.match(roundedPath(pts), /^M100 30 L.* Q/);
  const straight = route({ from: { item: "a" }, to: { item: "b" }, route: "straight" }, (id) => boxes[id]);
  assert.equal(straight.length, 2);
  assert.ok(elbow({ x: 0, y: 0, dx: 1, dy: 0 }, { x: 200, y: 0, dx: -1, dy: 0 }).length === 2, "facing points: one straight leg");

  const pos = flow([{ key: "s", w: 100, h: 50 }, { key: "a", w: 100, h: 50 }, { key: "b", w: 100, h: 50 }, { key: "e", w: 100, h: 50 }],
    [["s", "a"], ["s", "b"], ["a", "e"], ["b", "e"], ["e", "s"]]);
  assert.ok(pos.s.x < pos.a.x && pos.a.x === pos.b.x && pos.b.x < pos.e.x, JSON.stringify(pos));
  assert.notEqual(pos.a.y, pos.b.y);
  assert.equal(pos.s.y, pos.e.y, "single nodes sit on the middle line");

  const b = applyBoardOps(emptyBoard(), [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "" } }]).board;
  assert.deepEqual(freeSpot(emptyBoard(), "p1", 100, 100), { x: 0, y: 0 });
  assert.deepEqual(freeSpot(b, "p1", 100, 100), { x: 300, y: 0 });
});

test("a row of a table is as high as the lines its words take as drawn", () => {
  // (Widths in Public Sans: 233 of the 235 px there are.)
  const rows = [["Supplier", "What for"], ["Mover", "25 desks, crates, one day"], ["Shop", "Missing desks and chairs"]];
  const g = tableGrid({ kind: "table", w: 462, h: 0, size: 20, cols: [206, 256], rows });
  assert.ok(g.rows.every((h) => Math.round(h) === Math.round(g.rows[0])), g.rows.join());
});

test("a text that is centred or to the right is drawn as wide as it says; one to the left as wide as its words", async () => {
  const { document } = makeWindow();
  globalThis.document = document;
  const { drawItem } = await import("../viewer/wb-draw.js");
  const draw = (align) => drawItem("t", { kind: "text", x: 0, y: 0, w: 848, text: "Short", ...(align ? { align } : {}) }, {}).style;
  for (const a of ["right", "center"]) assert.equal(draw(a).width, "848px", a);
  for (const a of ["left", undefined]) { assert.equal(draw(a).maxWidth, "848px"); assert.ok(!draw(a).width); }
});
