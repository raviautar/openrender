// Undo on a whiteboard takes back only what the step changed: what an agent did meanwhile to the same item, section,
// page or stack stays (viewer/board-undo.js, through the ops the page and the server apply).
import test from "node:test";
import assert from "node:assert/strict";
import { applyBoardOps, emptyBoard, ordered, pageOfItem, duplicatePageOps } from "../viewer/board-ops.js";
import { undoOf } from "../viewer/board-undo.js";

const apply = (b, ...ops) => applyBoardOps(b, ops).board;
const sticky = (x = 0, y = 0, more = {}) => ({ kind: "sticky", page: "p1", x, y, w: 180, h: 180, text: "", ...more });
const add = (id, item, at) => ({ op: "item.add", id, item, ...(at === undefined ? {} : { at }) });
const set = (id, s) => ({ op: "item.update", id, set: s });
// mine, then theirs, then my undo (and what redo gives after it)
function undone(start, mine, theirs = []) {
  const a = apply(start, ...mine);
  const undo = undoOf(start, a);
  const b = theirs.length ? apply(a, ...theirs) : a;
  const c = apply(b, undo);
  return { b, c, redo: undoOf(b, c) };
}
const base = apply(emptyBoard(),
  add("sec", { kind: "section", page: "p1", x: 0, y: 0, w: 800, h: 600, title: "Ideas" }),
  add("a", sticky(20, 20, { text: "a", parent: "sec" })), add("b", sticky(300, 20, { text: "b" })), add("c", sticky(600, 20, { text: "c" })),
  add("ab", { kind: "connector", page: "p1", from: { item: "a" }, to: { item: "b" } }),
  add("t", { kind: "table", page: "p1", x: 0, y: 700, w: 240, h: 72, rows: [["A", "B"], ["1", "2"]], fills: { "0,0": "yellow" } }),
  { op: "page.add", page: { id: "p2", name: "Two" } }, { op: "page.add", page: { id: "p3", name: "Three", parent: "p2" } });

test("a move goes back, the agent's new words on the same sticky stay; a sticky the agent moved since stays put", () => {
  const { c, redo } = undone(base, [set("b", { x: 500, y: 90 })], [set("b", { text: "agent", fill: "blue" })]);
  assert.deepEqual([c.items.b.x, c.items.b.y, c.items.b.text, c.items.b.fill], [300, 20, "agent", "blue"]);
  assert.deepEqual([apply(c, redo).items.b.x, apply(c, redo).items.b.text], [500, "agent"]);
  // Only y was changed by the agent: x doesn't go back by itself, which would be a place nobody put it.
  const moved = undone(base, [set("b", { x: 500, y: 90 })], [set("b", { y: 400 })]);
  assert.deepEqual([moved.c.items.b.x, moved.c.items.b.y], [500, 400]);
  assert.equal(moved.redo, null, "nothing to take back");
});

test("my style and the agent's words on one sticky; my words when the agent wrote others", () => {
  assert.deepEqual(undone(base, [set("a", { bold: true, text: "mine" })], [set("a", { text: "theirs" })]).c.items.a, { ...base.items.a, text: "theirs" });
});

test("a sticky I added goes, but not once the agent wrote in it, moved it or joined an arrow to it", () => {
  const mine = [add("n", sticky(0, 900))];
  assert.equal(undone(base, mine).c.items.n, undefined);
  for (const theirs of [set("n", { text: "agent" }), set("n", { x: 5 }), add("ar", { kind: "connector", page: "p1", from: { item: "n" }, to: { item: "c" } })]) {
    const { b, c, redo } = undone(base, mine, [theirs]);
    assert.deepEqual(c, b);
    assert.equal(redo, null);
  }
});

test("a section I drew around things: undo lets mine go, but the section stays with what the agent put in it", () => {
  const mine = [add("box", { kind: "section", page: "p1", x: 250, y: 0, w: 700, h: 300, title: "" }), set("b", { parent: "box" }), set("c", { parent: "box" })];
  const plain = undone(base, mine);
  assert.deepEqual(plain.c, base);
  const { b, c } = undone(base, mine, [add("g", sticky(400, 50, { text: "agent", parent: "box" }))]);
  assert.deepEqual(c.items, b.items, "the section stays as it is, its members too");
});

test("something I pasted, one of it changed since: that one stays, with the section it is in", () => {
  const mine = [add("s2", { kind: "section", page: "p1", x: 0, y: 2000, w: 500, h: 500, title: "" }), add("k1", sticky(10, 2010, { parent: "s2" })), add("k2", sticky(210, 2010, { parent: "s2" }))];
  const { c } = undone(base, mine, [set("k1", { text: "agent" })]);
  assert.deepEqual(Object.keys(c.items).filter((k) => !base.items[k]).sort(), ["k1", "s2"]);
});

test("a delete comes back with its arrows and its place in the stack, not into a section that is gone", () => {
  const { c } = undone(base, [{ op: "item.remove", id: "a" }], [add("top", sticky(0, 1200)), { op: "item.remove", id: "sec" }]);
  assert.deepEqual(ordered(c), ["a", "b", "c", "ab", "t", "top"]);
  assert.equal(c.items.a.parent, undefined);
  assert.deepEqual(c.items.ab, base.items.ab);
  // The other end went meanwhile: the arrow has nothing to join, the sticky still comes back.
  const half = undone(base, [{ op: "item.remove", id: "a" }], [{ op: "item.remove", id: "b" }]).c;
  assert.ok(half.items.a && !half.items.ab);
});

test("bring to front, then undo: what was added on top or underneath since keeps its place", () => {
  const front = [{ op: "order.set", order: ["sec", "b", "c", "ab", "t", "a"] }];
  const { c } = undone(base, front, [add("top", sticky(0, 1200)), add("under", { kind: "section", page: "p1", x: 0, y: 1500, w: 300, h: 300 })]);
  assert.deepEqual(ordered(c), ["under", "sec", "a", "b", "c", "ab", "t", "top"]);
  // The agent put it elsewhere since: it stays there.
  const again = undone(base, front, [{ op: "order.set", order: ["sec", "b", "a", "c", "ab", "t"] }]);
  assert.deepEqual(ordered(again.c), ["sec", "b", "a", "c", "ab", "t"]);
});

test("a page I added goes, but not with the agent's things on it or a page under it", () => {
  const mine = [{ op: "page.add", page: { id: "new", name: "New" } }, add("m", sticky(0, 0, { page: "new" }))];
  assert.deepEqual(undone(base, mine).c, base);
  const { c } = undone(base, mine, [add("g", sticky(0, 0, { page: "new", text: "agent" }))]);
  assert.ok(c.pages.some((p) => p.id === "new"));
  assert.deepEqual(Object.keys(c.items).filter((k) => c.items[k].page === "new"), ["g"]);
  assert.ok(undone(base, mine, [{ op: "page.add", page: { id: "sub", name: "Sub", parent: "new" } }]).c.pages.some((p) => p.id === "new"));
  assert.equal(undone(base, mine, [{ op: "page.update", id: "new", set: { name: "Plan" } }]).c.pages.at(-1).name, "Plan");
});

test("a duplicated page with locked things on it goes whole", () => {
  const b = apply(base, set("a", { locked: true }));
  const { ops } = duplicatePageOps(b, "p1");
  assert.deepEqual(undone(b, ops).c, b);
});

test("a deleted page comes back among the pages as they are now, with its items and subpages", () => {
  const b = apply(base, add("x", sticky(0, 0, { page: "p3" })));
  const { c } = undone(b, [{ op: "page.remove", id: "p2", force: true }], [{ op: "page.add", page: { id: "p4", name: "Four" } }]);
  assert.deepEqual(c.pages.map((p) => [p.id, p.parent ?? null]), [["p1", null], ["p2", null], ["p3", "p2"], ["p4", null]]);
  assert.deepEqual(c.items.x, b.items.x);
});

test("a page renamed: undo takes the old name back into every mention, also one the agent wrote meanwhile", () => {
  const b = apply(base, set("a", { text: "see [Two](page:p2)" }));
  const { c } = undone(b, [{ op: "page.update", id: "p2", set: { name: "Plan" } }], [set("c", { text: "and [Plan](page:p2)" })]);
  assert.deepEqual([c.items.a.text, c.items.c.text, c.pages[1].name], ["see [Two](page:p2)", "and [Two](page:p2)", "Two"]);
});

test("a table: my cell goes back, the agent's other cell stays; a row I added stays once it was written in", () => {
  const { c } = undone(base, [set("t", { rows: [["A", "B"], ["mine", "2"]] })], [set("t", { rows: [["A", "agent"], ["mine", "2"]], fills: { "0,0": "yellow", "1,1": "blue" } })]);
  assert.deepEqual(c.items.t.rows, [["A", "agent"], ["1", "2"]]);
  const row = [set("t", { rows: [["A", "B"], ["1", "2"], ["", ""]], h: 108 })];
  assert.deepEqual(undone(base, row).c, base);
  const kept = undone(base, row, [set("t", { rows: [["A", "B"], ["1", "2"], ["agent", ""]] })]);
  assert.deepEqual(kept.c, kept.b);
});

test("an item locked since doesn't move, its words still go back", () => {
  const { c } = undone(base, [set("b", { x: 1, text: "mine" })], [set("b", { locked: true })]);
  assert.deepEqual([c.items.b.x, c.items.b.text, c.items.b.locked], [1, "b", true]);
});

test("items that name no page stay on their page when the pages' order is undone", () => {
  const b = { v: 2, pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], items: { a: { kind: "sticky", x: 0, y: 0, w: 9, h: 9, text: "" } }, order: ["a"] };
  const r = undone(b, [{ op: "page.move", id: "p1", at: 1 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(r.c)), b);
  const theirs = undone(b, [{ op: "item.remove", id: "a" }], [{ op: "page.move", id: "p1", at: 1 }]);
  assert.equal(pageOfItem(theirs.c, theirs.c.items.a), "p1");
});

test("an undo that isn't one is refused, not half applied", () => {
  for (const bad of [{ set: { b: { was: 1 } } }, { back: { q: sticky() } }, { go: [] }, { place: { b: {} } }, { pages: { back: { z: {} }, place: { z: { was: { at: 0 } } } } }, JSON.parse('{"set":{"b":{"was":{"__proto__":{"x":1}},"now":{}}}}')]) {
    assert.throws(() => apply(base, { op: "undo.board", ...bad }), { name: "Error", message: /^op 1 \(undo\.board\)/ });
  }
  // Values no item can hold are left out.
  assert.deepEqual(apply(base, { op: "undo.board", set: { b: { was: { x: "far" }, now: { x: 300 } } } }), base);
});

// Steps at random, undone and done again in order: the board is what it was each time. With someone else's steps in
// between, an undo is never refused and leaves a board that still holds together.
function chance(seed) { let s = seed; return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }; }
function randomOps(b, rnd, tag) {
  const ids = Object.keys(b.items), pick = (f = () => true) => { const l = ids.filter((k) => f(b.items[k])); return l[rnd(l.length || 1)]; };
  const page = b.pages[rnd(b.pages.length)].id, id = `${tag}${rnd(1e6)}`;
  const box = (it) => it.kind !== "connector";
  const a = pick(box), c = pick(box), any = pick(), sec = pick((it) => it.kind === "section");
  const list = [
    [add(id, sticky(rnd(900), rnd(900), { page }))], [add(id, { kind: "section", page, x: rnd(900), y: 0, w: 400, h: 300 }), ...(a ? [set(a, { parent: id })] : [])],
    a && c && a !== c && [add(id, { kind: "connector", page, from: { item: a }, to: { item: c } })],
    a && [set(a, { x: rnd(900), y: rnd(900) })], a && [set(a, { text: `w${rnd(99)}`, fill: "blue" })], a && sec && a !== sec && [set(a, { parent: sec })],
    any && [{ op: "item.remove", id: any }], a && [set(a, { locked: true })], a && [set(a, { locked: null })],
    [{ op: "order.set", order: ordered(b).sort(() => rnd(3) - 1) }], a && c && a !== c && [{ op: "group", ids: [a, c], group: id }], a && [{ op: "ungroup", ids: [a] }],
    [{ op: "page.add", page: { id, name: id, ...(rnd(2) ? { parent: page } : {}) } }], [{ op: "page.remove", id: page, force: true }],
    [{ op: "page.move", id: page, at: rnd(4) }], [{ op: "page.update", id: page, set: { name: id, parent: b.pages[rnd(b.pages.length)].id } }],
    [{ op: "page.update", id: page, set: { parent: null } }], duplicatePageOps(b, page).ops,
  ].filter(Boolean);
  return list[rnd(list.length)];
}
const step = (b, rnd, tag) => { for (;;) try { const ops = randomOps(b, rnd, tag); return apply(b, ...ops); } catch (e) { if (e.constructor.name !== "OpError") throw e; } };
function whole(b) {
  const pages = new Set(b.pages.map((p) => p.id));
  assert.ok(pages.size === b.pages.length && pages.size > 0);
  for (const p of b.pages) assert.ok(p.parent == null || pages.has(p.parent));
  assert.deepEqual([...b.order].sort(), Object.keys(b.items).sort());
  for (const it of Object.values(b.items)) {
    assert.ok(pages.has(pageOfItem(b, it)));
    assert.ok(it.parent == null || b.items[it.parent]?.kind === "section");
    for (const e of [it.from, it.to]) assert.ok(!e?.item || b.items[e.item]);
  }
}
test("steps at random undo and redo exactly", () => {
  for (let seed = 1; seed <= 150; seed++) {
    const rnd = chance(seed), boards = [base], undos = [];
    for (let i = 0; i < 12; i++) { const n = step(boards.at(-1), rnd, "i"); undos.push(undoOf(boards.at(-1), n)); boards.push(n); }
    let b = boards.at(-1);
    const redos = [];
    for (let i = 11; i >= 0; i--) { if (undos[i]) { const n = apply(b, undos[i]); redos.push([undoOf(b, n), i + 1]); b = n; } assert.deepEqual(b, boards[i], `seed ${seed} undo ${i}`); }
    for (const [r, i] of redos.reverse()) { b = apply(b, r); assert.deepEqual(b, boards[i], `seed ${seed} redo ${i}`); }
  }
});
test("steps at random with someone else's in between: undo never fails, and the board holds together", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = chance(seed * 7919), undos = [];
    let b = base;
    for (let i = 0; i < 12; i++) { const n = step(b, rnd, "i"); if (rnd(2)) undos.push(undoOf(b, n)); b = n; }
    while (undos.length) { const u = undos.pop(); if (u) { b = apply(b, u); whole(b); } }
  }
});
