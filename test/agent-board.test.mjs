// Whiteboards as an agent builds them through the tools: what is accepted does something, what isn't is refused by
// name, what the tools changed on their own is said, and what comes back is short. And the lines and tables they draw.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { BOARD_TOOLS } from "../mcp/board-tools.mjs";
import { HOW } from "../mcp/how.mjs";
import { applyBoardOps, invertBoardOps, emptyBoard, pasteOps, tableGrid, fitCols, FIELDS } from "../viewer/board-ops.js";
import { route, layConnectors, labelSize, midpoint, boxOf } from "../viewer/board-geom.js";
import { boardSvg } from "../lib/board-svg.mjs";
import { makeTurnInto } from "../lib/turn-into.mjs";
import { undoOf } from "../viewer/board-undo.js";

let S, T;
before(async () => {
  S = await startServer({ watch: false });
  const client = {
    async call(method, p, body) {
      const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new ToolError(j?.error || String(r.status));
      return j;
    },
  };
  T = makeTools({ client, link: (p) => S.url + p, agent: () => "tester" });
});
after(async () => { await S?.stop(); });
const text = (name, args) => T.call(name, args);
const ok = async (name, args) => { const t = await text(name, args); try { return JSON.parse(t); } catch { return t; } };
const no = (name, args, what) => assert.rejects(text(name, args), (e) => { assert.match(e.message, what); return true; });
const board = async (title = "Board") => (await ok("create_artifact", { type: "whiteboard", title })).id;
const raw = (id) => S.app.store.readBoard(id).board;

// Two pages: a section with two stickies and an arrow between them, and a free sticky; the second page has a section.
async function twoPages() {
  const id = await board();
  const r = await ok("add_items", { id, items: [
    { ref: "s", kind: "section", title: "One" }, { ref: "a", kind: "sticky", text: "a", section: "s" }, { ref: "b", kind: "sticky", text: "b", section: "s" },
    { ref: "f", kind: "sticky", text: "free" }, { ref: "ab", kind: "connector", from: "a", to: "b" }, { ref: "bf", kind: "connector", from: "b", to: "f" },
  ] });
  const at = Object.fromEntries(r.added.map((x) => [x.ref, x.id]));
  const page = (await ok("add_page", { id, name: "Two" })).page;
  const r2 = await ok("add_items", { id, page, items: [{ ref: "t", kind: "section", title: "Other" }, { kind: "sticky", text: "there", section: "t" }] });
  return { id, page, ...at, t: r2.added[0].id };
}

test("an item that goes to another page leaves the section that stays; a section takes its items along", async () => {
  const w = await twoPages();
  const r = await ok("whiteboard_ops", { id: w.id, ops: [{ op: "item.update", id: w.a, set: { page: w.page, section: null } }] });
  let b = raw(w.id);
  assert.equal(b.items[w.a].page, w.page);
  assert.ok(!("parent" in b.items[w.a]) && !("section" in b.items[w.a]), "in no section, and no field nobody reads");
  assert.ok(!b.items[w.ab], "an arrow can't join two pages");
  assert.match(r.notes.join(), new RegExp(`connector ${w.ab} is removed`));
  // Without a word about the section it leaves it too, and the answer says so.
  const r2 = await ok("whiteboard_ops", { id: w.id, ops: [{ op: "item.update", id: w.b, set: { page: w.page } }] });
  assert.ok(!raw(w.id).items[w.b].parent);
  assert.match(r2.notes.join(), /in no section/);
  // section in an op is the section it goes into.
  await ok("whiteboard_ops", { id: w.id, ops: [{ op: "item.update", id: w.b, set: { section: w.t } }] });
  assert.equal(raw(w.id).items[w.b].parent, w.t);

  const v = await twoPages();
  await ok("update_items", { id: v.id, items: [{ id: v.s, page: v.page }] });
  b = raw(v.id);
  for (const k of [v.s, v.a, v.b, v.ab]) assert.equal(b.items[k].page, v.page, "the section, its items and the arrow between them");
  assert.equal(b.items[v.a].parent, v.s);
  assert.ok(!b.items[v.bf] && b.items[v.f].page === "p1");
  // Clear of what that page held, with its items where they were in it.
  const there = boxOf(b.items[v.t]), came = boxOf(b.items[v.s]);
  assert.ok(came.x >= there.x + there.w || came.y >= there.y + there.h, JSON.stringify([there, came]));
  assert.ok(b.items[v.a].x > came.x && b.items[v.a].x < came.x + came.w);
  // And it can be taken back.
  const ops = [{ op: "item.update", id: v.t, set: { page: "p1" } }];
  assert.deepEqual(applyBoardOps(applyBoardOps(b, ops).board, invertBoardOps(b, ops)).board, b);
});

test("update_items moves items to another page and into a section there", async () => {
  const w = await twoPages();
  const r = await ok("update_items", { id: w.id, items: [{ id: w.f, page: w.page, section: w.t }] });
  const b = raw(w.id), f = b.items[w.f], t = b.items[w.t];
  assert.deepEqual([f.page, f.parent], [w.page, w.t]);
  assert.ok(f.x >= t.x && f.y >= t.y && f.x + f.w <= t.x + t.w && f.y + f.h <= t.y + t.h, "it stands inside it");
  assert.equal(r.now[0].page, w.page);
  await no("update_items", { id: w.id, items: [{ id: w.a, section: w.t }] }, new RegExp(`section ${w.t} is on page ${w.page}.*give ${w.a} page: "${w.page}"`));
  await no("update_items", { id: w.id, items: [{ id: w.a, page: "nope" }] }, /no page "nope"; the pages are p1/);
  assert.match(BOARD_TOOLS.find((t) => t.name === "update_items").description, /page moves one \(a section with what it holds\)/);
});

test("a field a kind doesn't have is refused, with what to use", async () => {
  const id = await board();
  const r = await ok("add_items", { id, items: [{ kind: "section", title: "S" }, { kind: "table", rows: [["a"], ["b"]] }, { kind: "sticky", text: "x" }] });
  const [s, t, k] = r.added.map((x) => x.id);
  await no("update_items", { id, items: [{ id: s, colour: "red" }] }, /a section has no field "colour": use fill\. It has .*title, size, fill/);
  await no("update_items", { id, items: [{ id: s, text: "New", bold: true }] }, /a section has no field "bold"/);
  await no("update_items", { id, items: [{ id: t, columns: [10] }] }, /a table has no field "columns": use cols/);
  await no("add_items", { id, items: [{ kind: "sticky", text: "ok" }, { kind: "sticky", words: "x" }] }, /item 2: a sticky has no field "words"\. It has .*text/);
  await no("whiteboard_ops", { id, ops: [{ op: "item.update", id: k, set: { rows: [["a"]] } }] }, /op 1 \(item\.update\): a sticky has no field "rows"/);
  await no("whiteboard_ops", { id, ops: [{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 9, h: 9, text: "", zindex: 3 } }] }, /no field "zindex"/);
  await no("update_items", { id, items: [{ id: s, kind: "sticky" }] }, /is a section; only a sticky, a shape, a text turn into each other/);
  assert.equal(Object.keys(raw(id).items).length, 3, "nothing of it landed");
  // The other size name is taken as meant.
  await ok("update_items", { id, items: [{ id: s, textSize: 24 }, { id: t, textSize: 18 }] });
  assert.equal(raw(id).items[s].size, 24);
  assert.equal(raw(id).items[t].size, 18);
  // A file written by hand may hold other fields: a copy of such an item is made without them.
  const b = { ...emptyBoard(), items: { q: { kind: "sticky", x: 0, y: 0, w: 9, h: 9, text: "", mine: 1 } }, order: ["q"] };
  const { ops } = pasteOps(b, [{ id: "q", item: b.items.q }], { page: "p1" });
  assert.equal(applyBoardOps(b, ops).board.order.length, 2);
  for (const kind of Object.keys(FIELDS)) assert.ok(BOARD_TOOLS[1].description.includes(kind), kind);
});

const LONG = "When does the old lease end, and can it run two weeks longer if the movers are late?";
test("a table's columns suit its words, long cells wrap, and what doesn't fit is named", async () => {
  const id = await board();
  const r = await ok("add_items", { id, items: [{ ref: "t", kind: "table", rows: [["Question", "Who", "By"], [LONG, "Finance", "Week 1"], ["Short", "HR", "Week 2"]] }] });
  assert.equal(r.notes, undefined);
  let t = raw(id).items[r.added[0].id], g = tableGrid(t);
  assert.ok(t.cols[0] > 2 * t.cols[1], `the long column is wider: ${t.cols}`);
  assert.equal(t.cols[0], 320);
  assert.equal(t.cols.reduce((a, b) => a + b), t.w);
  assert.deepEqual(g.cut, []);
  assert.ok(g.rows[1] > 50 && Math.round(g.rows[2]) === 36, `the long row is higher: ${g.rows}`);
  assert.equal(t.h, g.h);
  assert.deepEqual((await ok("get_whiteboard", { id })).items[0].cols, t.cols, "the widths come back when read");

  // A width that is given stays, and is shared out.
  const n = await ok("add_items", { id, items: [{ kind: "table", w: 400, h: 40, rows: [["Question", "By"], [LONG, "Week 1"]] }] });
  assert.equal(n.added[0].w, 400);
  assert.ok(n.added[0].h > 80);
  assert.match(n.notes.join(), /high, not 40, to hold its words/);
  // Other words: columns that were the tool's are made anew, ones that were set stay.
  await ok("update_items", { id, items: [{ id: r.added[0].id, rows: [["Question", "Who", "By"], ["Short", LONG, "Week 1"]] }] });
  t = raw(id).items[r.added[0].id];
  assert.ok(t.cols[1] > t.cols[0], String(t.cols));
  await ok("update_items", { id, items: [{ id: r.added[0].id, cols: [200, 150, 100] }] });
  const u = await ok("update_items", { id, items: [{ id: r.added[0].id, rows: [["Question", "Who", "By"], [LONG, "Finance", "Week 1"]] }] });
  t = raw(id).items[r.added[0].id];
  assert.deepEqual([t.cols, t.w], [[200, 150, 100], 450]);
  assert.equal(u.now[0].h, tableGrid(t).h);
  // Cells typed one at a time keep the table high enough too.
  const low = t.h;
  await ok("whiteboard_ops", { id, ops: [{ op: "table.cells", id: r.added[0].id, cells: { "1,2": LONG } }] });
  assert.ok(raw(id).items[r.added[0].id].h > low);
  const bad = await ok("update_items", { id, items: [{ id: r.added[0].id, cols: [40, 150, 100] }] });
  assert.match(bad.notes.join(), /a word is wider than its column in cell 0,0/);
  await no("update_items", { id, items: [{ id: r.added[0].id, cols: [40] }] }, /cols is the width of each column in pixels: 3 numbers/);
  await no("add_items", { id, items: [{ kind: "table", rows: [["a"], ["x".repeat(201)]] }] }, /item 1 \(table\).*cell 1,0 has 201/);
});

test("a person's table keeps its columns and its one line a cell, and reading it names the cells that are cut", async () => {
  const id = await board();
  S.app.store.boardOps(id, [{ op: "item.add", id: "t", item: { kind: "table", x: 0, y: 0, w: 240, h: 72, rows: [["Question", "By"], [LONG, "Week 1"]] } }]);
  const it = raw(id).items.t, g = tableGrid(it);
  assert.deepEqual([it.w, it.h, it.cols], [240, 72, undefined]);
  assert.deepEqual([g.wraps, g.cols, g.rows], [false, [120, 120], [36, 36]]);
  assert.deepEqual((await ok("get_whiteboard", { id })).items[0].cut, ["1,0"]);
  // Moving it leaves it as it is; new words from an agent make it fit.
  await ok("update_items", { id, items: [{ id: "t", x: 50 }] });
  assert.equal(raw(id).items.t.cols, undefined);
  await ok("update_items", { id, items: [{ id: "t", rows: [["Question", "By"], [LONG, "Week 2"]] }] });
  assert.deepEqual(tableGrid(raw(id).items.t).cut, []);
  assert.deepEqual(fitCols({ rows: [["a", "b"], ["1", "2"]] }), { cols: [120, 120], w: 240 });
});

test("a section's title has a size, and one that doesn't fit is named", async () => {
  const id = await board();
  const r = await ok("add_items", { id, layout: "column", items: [{ kind: "section", title: "Big", size: 40 }, { kind: "section", title: "A title that is far too long for a section this narrow", size: 40, w: 300, h: 200 }] });
  const [a, b] = r.added;
  assert.ok(b.y - (a.y + a.h) >= 58, "its title has room above it");
  assert.match(r.notes.join(), /its title is cut at 300 wide/);
  assert.match(boardSvg(raw(id), [a.id]).svg, /font-size="40"[^>]*>Big</);
});

// The "fixes" arrows of a retro: two that run along the same line over the cards.
test("two arrows that would run along one line go side by side, each label on its own", () => {
  const boxes = { a: { x: 560, y: 40, w: 180, h: 180 }, b: { x: 772, y: 40, w: 180, h: 180 }, c: { x: 1080, y: 40, w: 180, h: 180 }, d: { x: 1292, y: 40, w: 180, h: 180 } };
  const obstacles = Object.entries(boxes).map(([id, b]) => ({ id, ...b })), boxFor = (k) => boxes[k];
  const conn = (from, to, label) => ({ kind: "connector", from: { item: from }, to: { item: to }, label });
  const list = [["one", conn("a", "c", "fixes")], ["two", conn("b", "d", "fixes")]].map(([id, it]) => ({ id, it, pts: route(it, boxFor, obstacles) }));
  const level = (pts) => pts[1].y;
  assert.equal(level(list[0].pts), level(list[1].pts), "on their own they share a line");
  const out = layConnectors(list, obstacles);
  assert.ok(Math.abs(level(out.get("one")) - level(out.get("two"))) >= 16, JSON.stringify([...out]));
  const inBox = (p, q, m) => Math.max(p.x, q.x) > m.x - 23 && Math.min(p.x, q.x) < m.x + 23 && Math.max(p.y, q.y) > m.y - 10 && Math.min(p.y, q.y) < m.y + 10;
  for (const [me, other] of [["one", "two"], ["two", "one"]]) {
    const m = out.get(me).label || midpoint(out.get(me)), pts = out.get(other);
    assert.ok(!pts.slice(1).some((q, i) => inBox(pts[i], q, m)), `the label of ${me} is struck through`);
  }
  // Nothing on top of it: the very same route. Arrows from one side fan out from one line, as before.
  const fan = [["x", conn("a", "b")], ["y", conn("c", "d")]].map(([id, it]) => ({ id, it, pts: route(it, boxFor, obstacles) }));
  const same = layConnectors(fan, obstacles);
  for (const c of fan) assert.equal(same.get(c.id), c.pts);
});

// "yes" and "no" on a flow with large words were 13 px whatever stood around them: unreadable with the board in view.
test("an arrow's label is as large as the words it stands between ask for, on the board and in its picture", () => {
  const items = { a: { kind: "shape", textSize: 30 }, b: { kind: "sticky", size: 24 }, c: { kind: "shape" }, i: { kind: "sticker", size: 64 } }, of = (from, to) => labelSize({ from, to }, (k) => items[k]);
  assert.equal(of({ item: "a" }, { item: "b" }), 19);
  assert.equal(of({ item: "a" }, { item: "c" }), 13, "beside ordinary words it is what it was");
  assert.equal(of({ item: "i" }, { x: 0, y: 0 }), 13);
  const shape = (x, text) => ({ kind: "shape", shape: "rect", page: "p", x, y: 0, w: 300, h: 120, text, textSize: 30 });
  const board = { v: 2, pages: [{ id: "p", name: "Page 1" }], items: { a: shape(0, "Ordered"), b: shape(500, "Sent"), l: { kind: "connector", page: "p", from: { item: "a" }, to: { item: "b" }, label: "yes" } }, order: ["a", "b", "l"] };
  assert.match(boardSvg(board, board.order).svg, /font-size="24"[^>]*>yes</);
});

test("a short labelled arrow runs straight, and its label doesn't hide it", () => {
  const boxes = { a: { x: 0, y: 0, w: 200, h: 120 }, b: { x: 0, y: 170, w: 200, h: 120 }, c: { x: 240, y: 10, w: 100, h: 60 } }, boxFor = (k) => boxes[k];
  const it = { kind: "connector", from: { item: "a" }, to: { item: "b" }, label: "no" };
  assert.deepEqual([...route(it, boxFor)], [{ x: 100, y: 120 }, { x: 100, y: 170 }]);
  const side = route({ from: { item: "a" }, to: { item: "c" } }, boxFor);
  assert.ok(side.every((p, i) => !i || p.x >= side[i - 1].x), `it never turns back: ${JSON.stringify(side)}`);
  const flat = { kind: "connector", from: { x: 0, y: 0 }, to: { x: 50, y: 0 }, label: "a long answer" };
  const pts = layConnectors([{ id: "f", it: flat, pts: route(flat, () => null) }]).get("f");
  assert.ok(pts.label.y < -10, "beside the line");
});

test("a section that grows says so; one whose things fit keeps the size it was given; equal contents, equal sections", async () => {
  const id = await board();
  const four = (s) => ["1", "2", "3", "4"].map((t) => ({ kind: "sticky", text: t, section: s }));
  const r = await ok("add_items", { id, items: [{ ref: "a", kind: "section", title: "A", w: 460, h: 640 }, { ref: "b", kind: "section", title: "B" }, { ref: "c", kind: "section", title: "C" }, { ref: "d", kind: "section", title: "D", w: 200, h: 100 }, ...four("a"), ...four("b"), ...four("c"), ...four("d")] });
  const at = Object.fromEntries(r.added.filter((x) => x.ref).map((x) => [x.ref, x]));
  assert.deepEqual([at.a.w, at.a.h], [460, 640]);
  assert.deepEqual([at.b.w, at.b.h], [at.c.w, at.c.h]);
  assert.ok(at.b.h <= 392 + 80, `no higher than what it holds: ${at.b.h}`);
  assert.equal(r.notes.length, 1);
  assert.match(r.notes[0], /section d is \d+ x \d+, larger than you gave \(200 x 100\)/);
  const b = raw(id);
  for (const it of Object.values(b.items)) if (it.parent) { const s = b.items[it.parent]; assert.ok(it.x >= s.x + 16 && it.x + it.w <= s.x + s.w - 16 && it.y + it.h <= s.y + s.h - 16); }
  // A section that was there grows under what it holds.
  const more = await ok("add_items", { id, items: four(at.b.id) });
  assert.match(more.notes[0], new RegExp(`section ${at.b.id} grew from`));
  // A new section with things in it goes into one that is there, and everything has its place.
  const deep = await ok("add_items", { id, items: [{ ref: "in", kind: "section", title: "In", section: at.c.id }, { ref: "x", kind: "sticky", text: "x", section: "in" }] });
  const n = raw(id), [inner, x] = deep.added.map((e) => n.items[e.id]), c = n.items[at.c.id];
  const holds = (o, q) => q.x >= o.x && q.y >= o.y && q.x + q.w <= o.x + o.w && q.y + q.h <= o.y + o.h;
  assert.ok(holds(c, inner) && holds(inner, x), JSON.stringify([c, inner, x]));
  // One with a spot of its own outside the section it names is told, and the section doesn't stretch to it.
  const far = await ok("add_items", { id, items: [{ kind: "sticky", text: "far", x: 9000, y: 9000, section: at.a.id }] });
  assert.match(far.notes[0], /stands outside its frame/);
  assert.equal(raw(id).items[at.a.id].w, 460);
});

test("a whiteboard reads as one line an item, with what is as usual left out", async () => {
  const id = await board();
  const items = Array.from({ length: 40 }, (_, i) => ({ ref: `n${i}`, kind: "shape", text: `Step ${i}`, textSize: 16, border: 0 }));
  await ok("add_items", { id, layout: "grid", items: [...items, { kind: "connector", from: "n0", to: "n1", route: "elbow", head: "end" }] });
  const t = await text("get_whiteboard", { id });
  assert.ok(t.split("\n").length < 55, `${t.split("\n").length} lines`);
  assert.ok(t.length < 41 * 130, `${t.length} characters`);
  const r = JSON.parse(t);
  assert.deepEqual(Object.keys(r.items[0]), ["id", "kind", "x", "y", "w", "h", "text", "fill"]);
  assert.deepEqual(Object.keys(r.items[40]), ["id", "kind", "from", "to"]);
});

test("a new page never has the id of one that was removed", async () => {
  const id = await board();
  const one = (await ok("add_page", { id, name: "Two" })).page;
  await ok("remove_page", { id, page: one });
  assert.notEqual((await ok("add_page", { id, name: "Three" })).page, one);
});

test("what the tools take in every chat is short, and says what works", () => {
  const size = (n) => { const t = BOARD_TOOLS.find((x) => x.name === n); return JSON.stringify({ name: t.name, description: t.description, inputSchema: t.inputSchema }).length; };
  assert.ok(size("add_items") < 1100, String(size("add_items")));
  assert.ok(size("update_items") < 600, String(size("update_items")));
  // The colours and every kind's fields come once, with what create_artifact or the first get_whiteboard answers.
  assert.match(HOW.whiteboard, /any CSS name \(red\) or #hex/);
  assert.match(BOARD_TOOLS[1].description, /All fields: with the first get_whiteboard/);
});

test("a whiteboard into a doc keeps who a colour stands for, the flow under its heading, a card's link, and says what is lost", () => {
  const { store } = S.app, T2 = makeTurnInto({ store, docs: S.app.docs });
  const turn = (ops) => { const id = store.create({ type: "whiteboard", title: "Move" }).id; store.boardOps(id, ops); const r = T2.turnInto(id, "doc"); return { left: r.left, md: S.app.docs.readTab(r.id, null).markdown }; };
  const add = (id, item) => ({ op: "item.add", id, item }), box = (x, y, text, fill, more = {}) => ({ kind: "shape", shape: "rect", x, y, w: 180, h: 60, text, fill, ...more });
  const r = turn([
    { op: "page.add", page: { id: "it", name: "IT plan" } },
    add("h", { kind: "text", x: 0, y: 0, w: 900, size: 40, text: "Office move" }),
    add("l", { kind: "text", x: 0, y: 60, w: 900, text: "Blue is Facilities, green is HR. Red is about the lease." }),
    add("w", { kind: "section", x: 0, y: 200, w: 240, h: 400, title: "Week 1" }),
    add("wh", { kind: "text", x: 20, y: 210, w: 200, size: 22, bold: true, text: "Decide", parent: "w" }),
    add("w1", box(20, 260, "Measure the office", "blue", { parent: "w" })), add("w2", box(20, 340, "Tell everyone", "green", { parent: "w" })), add("w3", box(20, 420, "Sign it", "#F28B82", { parent: "w" })),
    add("w4", box(20, 500, "Book the van", "purple", { parent: "w" })),
    add("f", { kind: "section", x: 300, y: 200, w: 700, h: 300, title: "Desks" }),
    add("fh", { kind: "text", x: 320, y: 210, w: 400, size: 22, bold: true, text: "How one desk gets moved", parent: "f" }),
    add("f1", box(320, 300, "Number it", "white", { parent: "f" })), add("f2", box(620, 300, "Load it", "white", { parent: "f" })),
    add("fc", { kind: "connector", from: { item: "f1" }, to: { item: "f2" } }),
    add("c", { kind: "pagecard", x: 1100, y: 200, w: 240, h: 180, target: "it" }),
    add("t", { kind: "table", x: 1100, y: 500, w: 240, h: 72, rows: [["What", "Cost"], ["Van", "90"]], fills: { "1,0": "orange", "1,1": "orange" }, heat: [1] }),
    add("i1", { kind: "sticky", page: "it", x: 0, y: 0, w: 180, h: 180, text: "Order the line", fill: "yellow" }),
  ]);
  assert.match(r.md, /## Week 1: Decide\n\n- Measure the office _\(Facilities\)_\n- Tell everyone _\(HR\)_\n- Sign it _\(about the lease\)_\n- Book the van\n/);
  assert.match(r.md, /## Desks: How one desk gets moved\n\n```mermaid/);
  assert.match(r.md, /See the page \[IT plan\]\(#it-plan\)/);
  assert.match(r.md, /\n# IT plan\n/);
  for (const [i, l] of r.md.split("\n").entries()) if (/^#{2,3} /.test(l)) assert.doesNotMatch(r.md.split("\n").slice(i + 1).find((x) => x.trim()) ?? "#", /^#{1,2} /, `nothing under ${l}`);
  assert.match(r.left.join("\n"), /the colours of stickies and shapes \(purple\)/);
  assert.match(r.left.join("\n"), /the colours of 2 cells in the table “What”/);
  assert.match(r.left.join("\n"), /the heat map shading/);

  // The rows of a board name who does it too, also where the colour says something else.
  const lanes = turn([
    add("s", { kind: "section", x: 0, y: 0, w: 200, h: 400, title: "Teams" }), add("a", box(10, 20, "Facilities", "blue", { parent: "s" })), add("b", box(10, 200, "Finance", "yellow", { parent: "s" })),
    add("n", { kind: "text", x: 0, y: 500, w: 400, text: "Blue is Facilities, yellow is Finance, red is the lease" }),
    ...[0, 1].flatMap((i) => [add(`w${i}`, { kind: "section", x: 220 + i * 220, y: 0, w: 200, h: 400, title: `Week ${i + 1}` }), add(`x${i}`, box(230 + i * 220, 20, `Carry ${i}`, "blue", { parent: `w${i}` })), add(`y${i}`, box(230 + i * 220, 200, `Pay ${i}`, "yellow", { parent: `w${i}` }))]),
    add("z", box(230, 280, "Sign", "red", { parent: "w0" })),
  ]);
  assert.match(lanes.md, /- Carry 0 _\(Facilities\)_\n- Pay 0 _\(Finance\)_\n- Sign _\(Finance, the lease\)_/);
});

test("turn_into tells an agent that what was left out is only in its answer, and the doc has none of it", async () => {
  const id = await board("Plan");
  await ok("add_items", { id, items: [{ kind: "sticky", text: "Pack" }, { kind: "sticker", name: "star", x: 5000, y: 0 }] });
  const r = await ok("turn_into", { id, to: "doc" });
  assert.deepEqual(r.left, ["a star sticker on no item"]);
  assert.match(r.tell, /the new one doesn't say it/);
  assert.doesNotMatch(S.app.docs.readTab(r.id, null).markdown, /Not in this doc|star/);
  assert.match((await ok("turn_into", { id, to: "slides" })).tell, /also on a skipped slide at the end/);
});

test("a sticky, a shape and a text turn into each other in place: the id, its arrows, its words and colour stay; undo takes it back whole", async () => {
  const id = await board();
  const r = await ok("add_items", { id, items: [{ kind: "sticky", text: "Drop off", fill: "blue", size: 20, rot: 3, by: "Bo", ref: "a" }, { kind: "text", text: "Fix\nTest", ref: "b" }, { kind: "connector", from: "a", to: "b" }] });
  const [a, b2, k] = r.added.map((x) => x.id);
  await ok("update_items", { id, items: [{ id: a, kind: "shape", shape: "diamond" }, { id: b2, kind: "sticky" }] });
  const its = raw(id).items;
  assert.deepEqual({ ...its[a], x: 0, y: 0 }, { kind: "shape", shape: "diamond", x: 0, y: 0, w: 180, h: 180, text: "Drop off", fill: "blue", textSize: 20, author: "Bo", page: its[a].page });
  assert.equal(its[b2].kind, "sticky");
  assert.ok(its[b2].w === 180 && its[b2].h >= 180, "a text turns into a square sticky: " + JSON.stringify(its[b2]));
  assert.deepEqual([its[k].from.item, its[k].to.item], [a, b2], "the arrow still joins them");
  // A section doesn't turn, and nor does a locked sticky.
  await ok("update_items", { id, items: [{ id: b2, locked: true }] });
  await no("update_items", { id, items: [{ id: b2, kind: "text" }] }, /locked/);
  // Undo, as the page does it: the shape is the sticky it was, rot and all.
  const before = { ...emptyBoard(), items: { a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "x", rot: 3, size: 20 } }, order: ["a"] };
  const after = applyBoardOps(before, [{ op: "item.update", id: "a", set: { kind: "shape" } }]).board;
  assert.deepEqual(after.items.a, { kind: "shape", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "x", textSize: 20, shape: "rect" });
  assert.deepEqual(applyBoardOps(after, [undoOf(before, after)]).board.items.a, before.items.a);
});
