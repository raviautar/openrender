// What somebody puts on a whiteboard while another person deletes the thing it is on: the one who deletes hears of it,
// and Undo brings it back with it, as they are told. Also: an edit kept from an earlier visit and refused is said also
// when the board can't be read then; Undo and Redo of words somebody else wrote beside. The page is viewer/wb-sync.js on a
// real server. Orders found by board-random.test.mjs.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { createBoardSync } from "../viewer/wb-sync.js";
import { applyBoardOps, wordsOfItem } from "../viewer/board-ops.js";
import { words3 } from "../viewer/words3.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error(`waited too long for ${fn}`); await sleep(2); } }
const call = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { ok: r.ok, body: await r.json() }; };
const memory = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const sticky = (text, x, more = {}) => ({ kind: "sticky", page: "p1", x, y: 0, w: 180, h: 180, text, ...more });
const START = [
  { op: "page.add", page: { id: "p2", name: "Two" } },
  { op: "item.add", id: "s1", item: sticky("kiwi", 0) }, { op: "item.add", id: "s2", item: sticky("fig", 300) }, { op: "item.add", id: "s3", item: sticky("plum", 0, { page: "p2" }) },
  { op: "item.add", id: "c1", item: { kind: "connector", page: "p1", from: { item: "s1" }, to: { item: "s2" }, label: "then" } },
  { op: "item.add", id: "t1", item: { kind: "table", page: "p1", x: 600, y: 0, w: 240, h: 108, rows: [["A", "B"], ["1", "2"], ["3", "4"]] } },
];
let tabs = 0;
async function board() {
  const id = (await call("POST", "/api/artifacts", { type: "whiteboard", title: "Late" })).body.id;
  const theirs = async (...ops) => { const r = await call("POST", `/api/artifacts/${id}/board/ops`, { ops }); assert.ok(r.ok, JSON.stringify(r.body)); };
  await theirs(...START);
  return { id, theirs, now: async () => (await call("GET", `/api/artifacts/${id}/board`)).body.board };
}
async function open(id, { storage = memory(), read } = {}) {
  const P = { S: { readOnly: false, pageId: "p1" }, told: [] };
  P.sync = createBoardSync({
    S: P.S, id, client: `tab-${++tabs}`, session: memory(), toast: (m) => { P.told.push(m); return { remove() {} }; }, retry: () => 20,
    read: read || (async () => (await call("GET", `/api/artifacts/${id}/board`)).body),
    queue: { url: `${S.url}/api/artifacts/${id}/board/ops`, storage, wait: () => 5, timeout: () => 3000, openNow: async () => new Set() },
  });
  await P.sync.start();
  P.saved = () => until(() => !P.sync.Q.size && !P.sync.stale);
  return P;
}
const shown = (b, k) => { const it = b.items[k], on = Object.entries(b.items).filter(([, c]) => c.from?.item === k || c.to?.item === k); return { ...(it.text != null ? { text: it.text } : {}), ...(it.rows ? { rows: it.rows } : {}), arrows: on.map(([x]) => x), labels: Object.fromEntries(on.map(([x, c]) => [x, c.label ?? ""])) }; };

for (const [what, late, del, has] of [
  ["a sticky's words", { op: "item.update", id: "s2", set: { text: "fig late" } }, (b) => ({ op: "item.remove", id: "s2", was: shown(b, "s2") }), (b) => b.items.s2?.text === "fig late"],
  ["a word in a table", { op: "table.cells", id: "t1", cells: { "1,1": "late" } }, (b) => ({ op: "item.remove", id: "t1", was: shown(b, "t1") }), (b) => b.items.t1?.rows[1][1] === "late"],
  ["a word in a table's row", { op: "table.cells", id: "t1", cells: { "1,1": "late" } }, (b) => ({ op: "row.remove", id: "t1", at: 1, was: { rows: b.items.t1.rows } }), (b) => b.items.t1?.rows[1]?.[1] === "late"],
  ["the words on an arrow", { op: "item.update", id: "c1", set: { label: "late" } }, (b) => ({ op: "item.remove", id: "s2", was: shown(b, "s2") }), (b) => b.items.c1?.label === "late"],
  ["the words on the arrow itself", { op: "item.update", id: "c1", set: { label: "then late" } }, () => ({ op: "item.remove", id: "c1", was: { label: "then" } }), (b) => b.items.c1?.label === "then late"],
  ["a sticky on a page", { op: "item.add", id: "s9", item: sticky("late", 400, { page: "p2" }) }, (b) => ({ op: "page.remove", id: "p2", force: true, was: { s3: wordsOfItem(b.items.s3) } }), (b) => b.items.s9?.text === "late"],
  ["words in a sticky on a page", { op: "item.update", id: "s3", set: { text: "plum late" } }, (b) => ({ op: "page.remove", id: "p2", force: true, was: { s3: wordsOfItem(b.items.s3) } }), (b) => b.items.s3?.text === "plum late"],
]) test(`${what}, put there while it is deleted elsewhere: said, and Undo brings it back`, async () => {
  const b = await board(), P = await open(b.id);
  await b.theirs(late);
  assert.ok(P.sync.commit([del(P.S.data)], { label: "Delete" }));
  await P.saved();
  assert.ok(!has(await b.now()), "it went");
  assert.equal(P.told.length, 1, P.told.join(" | "));
  assert.match(P.told[0], /since.*late.*Undo brings it back/);
  P.sync.undo();
  await P.saved();
  assert.ok(has(await b.now()), JSON.stringify((await b.now()).items));
  assert.deepEqual(JSON.parse(JSON.stringify(P.S.data.items)), (await b.now()).items);
  P.sync.stop();
});

test("a row deleted after another came in above it: that row goes, not the one in its old place", async () => {
  const b = await board(), P = await open(b.id);
  await b.theirs({ op: "row.add", id: "t1", at: 1, cells: ["new", "row"] });
  P.sync.commit([{ op: "row.remove", id: "t1", at: 1, was: { rows: P.S.data.items.t1.rows } }]);
  await P.saved();
  assert.deepEqual((await b.now()).items.t1.rows, [["A", "B"], ["new", "row"], ["3", "4"]]);
  P.sync.stop();
});

test("an edit kept from an earlier visit that is refused is said, also when the board can't be read then", async () => {
  const b = await board(), storage = memory();
  storage.setItem(`oa-unsaved:${b.id}:tab-gone`, JSON.stringify({ at: 1, batches: [{ id: "bearlier1", ops: [{ op: "item.update", id: "gone", set: { text: "my words" } }] }] }));
  const told = [];
  const Sx = { readOnly: false, pageId: "p1" };
  const sync = createBoardSync({ S: Sx, id: b.id, client: "tab-next", session: memory(), toast: (m) => { told.push(m); return { remove() {} }; }, read: async () => { throw new Error("no connection"); },
    queue: { url: `${S.url}/api/artifacts/${b.id}/board/ops`, storage, wait: () => 5, timeout: () => 3000, openNow: async () => new Set() } });
  await assert.rejects(sync.start());
  assert.equal(storage.length, 0, "it is no longer kept");
  assert.match(told.join(" | "), /couldn't be saved/);
  sync.stop();
});

test("undone after somebody wrote right before it: only one's own word goes, and Redo puts it in once", () => {
  assert.equal(words3("plan mine", "plan", "plan theirs mine"), "plan theirs");
  assert.equal(words3("a b c", "a c", "a x b c"), "a x c");
  assert.equal(words3("one two", "one three", "one x two"), null, "changed both ways: still told");
  let b = applyBoardOps({ v: 2 }, [{ op: "item.add", id: "s", item: { ...sticky("plan theirs mine", 0), page: undefined } }].map((o) => { delete o.item.page; return o; })).board;
  b = applyBoardOps(b, [{ op: "undo.board", first: "p1", set: { s: { was: { text: "plan" }, now: { text: "plan mine" } } } }]).board;
  assert.equal(b.items.s.text, "plan theirs");
  b = applyBoardOps(b, [{ op: "undo.board", first: "p1", set: { s: { was: { text: "plan mine" }, now: { text: "plan" } } } }]).board;
  assert.equal(b.items.s.text, "plan theirs mine");
});

test("two words written in the same empty place, or taken out side by side: apart, and once", () => {
  assert.equal(words3("", "mine", "theirs"), "theirs mine");
  assert.equal(words3("plan", "plan mine", "plan theirs"), "plan theirs mine");
  assert.equal(words3("a b c", "a", "c"), "", "each took out what the other left: all of it goes");
  assert.equal(words3("a b c d", "a d", "a c d"), "a d");
  assert.equal(words3("a b c", "a c mine", "theirs b"), "theirs mine", "no space left twice");
  // Undo and Redo of a word beside which somebody took out the rest: not in twice.
  let b = applyBoardOps({ v: 2 }, [{ op: "item.add", id: "s", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "mine" } }]).board;
  b = applyBoardOps(b, [{ op: "undo.board", first: "p1", set: { s: { was: { text: "plan" }, now: { text: "plan mine" } } } }]).board;
  assert.equal(b.items.s.text ?? "", "");
  b = applyBoardOps(b, [{ op: "undo.board", first: "p1", set: { s: { was: { text: "plan mine" }, now: { text: "plan" } } } }]).board;
  assert.equal(b.items.s.text, "mine");
});

test("an arrow's words emptied while somebody else writes in them: theirs stay", async () => {
  const b = await board(), P = await open(b.id);
  await b.theirs({ op: "item.update", id: "c1", set: { label: "then late" } });
  P.sync.commit([{ op: "item.update", id: "c1", set: { label: null }, was: { label: "then" } }]);
  await P.saved();
  assert.equal((await b.now()).items.c1.label, "late");
  P.sync.commit([{ op: "item.update", id: "c1", set: { label: null }, was: { label: "late" } }]);
  await P.saved();
  assert.equal((await b.now()).items.c1.label, undefined);
  P.sync.stop();
});

test("an arrow drawn to a sticky that somebody put on another page meanwhile: said, and it doesn't stay with an end there", async () => {
  const b = await board(), P = await open(b.id);
  await b.theirs({ op: "item.update", id: "s2", set: { page: "p2" } });
  P.sync.commit([{ op: "item.add", id: "c2", item: { kind: "connector", page: "p1", from: { item: "t1" }, to: { item: "s2" }, label: "see" } }], { label: "Draw an arrow" });
  await P.saved();
  const now = await b.now();
  assert.equal(now.items.c2, undefined);
  assert.match(P.told.join(" | "), /c2 is removed: its two ends are on different pages/);
  // ... and both ends there: it goes along
  await b.theirs({ op: "item.add", id: "c3", item: { kind: "connector", page: "p1", from: { item: "s3" }, to: { item: "s2" } } });
  assert.equal((await b.now()).items.c3.page, "p2");
  P.sync.stop();
});

test("a move out of a section undone after the sticky, or the section, went to another page: in no section, not in one on another page", async () => {
  const b = await board();
  await b.theirs({ op: "item.add", id: "sec", item: { kind: "section", page: "p1", x: 0, y: 400, w: 900, h: 600, title: "Here" } }, { op: "item.update", id: "s1", set: { parent: "sec" } });
  const P = await open(b.id);
  P.sync.commit([{ op: "item.update", id: "s1", set: { parent: null } }], { label: "Move" });
  await P.saved();
  await b.theirs({ op: "item.update", id: "sec", set: { page: "p2" } });
  P.sync.undo();
  await P.saved();
  const now = await b.now(), s1 = now.items.s1;
  assert.ok(!s1.parent || (now.items[s1.parent].page ?? "p1") === (s1.page ?? "p1"), JSON.stringify([s1, now.items.sec]));
  assert.equal(s1.page ?? "p1", "p1");
  P.sync.stop();
});
