// Two people in one design, neither having the other's change yet: what goes unseen with something deleted is said, and
// Undo brings that back too, as it says; a save right after somebody else's leaves the page knowing it isn't up to date;
// words put in an artboard while the server was away show once they are in; Redo leaves others' words as they are, once.
// Orders found by design-random.test.mjs, on a real server with its page.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { DESIGN } from "./design-random.test.mjs";
import { openDesign, memoryStorage } from "./deck-page.mjs";
import { createDesignSave } from "../viewer/design-save.js";
import { applyEdits, undoOp } from "../viewer/canvas-undo.js";
import { invertOps, normalize, shownOn, withWas } from "../viewer/canvas-ops.js";
import { textHash } from "../viewer/board-source.js";

let srv;
before(async () => { srv = await startServer({ watch: false, browser: null }); });
after(() => srv.stop());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error(`waited too long for ${fn}`); await sleep(2); } }
const memory = () => { const m = new Map(); return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const html = (t) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><h1>${t}</h1></x-dc></body></html>`;
const note = (text, x, more = {}) => ({ page: "p1", x, y: 0, w: 180, h: 180, text, ...more }), entry = (title, more = {}) => ({ page: "p1", x: 0, y: 600, w: 390, h: 300, title, ...more });
const START = [
  { op: "page.add", page: { id: "p2", name: "Two" } }, { op: "note.add", id: "n1", note: note("kiwi", 0) },
  { op: "note.add", id: "n2", note: note("plum", 0, { page: "p2" }) }, { op: "board.add", file: "two.dc.html", entry: entry("Two", { page: "p2" }), html: html("grape") },
  { op: "board.add", file: "one.dc.html", entry: entry("One"), html: html("fig") },
];
async function design() {
  const call = async (method, p, body) => { const r = await fetch(srv.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }), j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };
  const id = (await call("POST", "/api/artifacts", { type: "design", title: "Together" })).id;
  const theirs = (...ops) => call("POST", `/api/artifacts/${id}/canvas/ops`, { ops });
  await theirs(...START);
  return { id, theirs, now: async () => (await call("GET", `/api/artifacts/${id}/canvas`)).canvas, file: async (f) => { const r = await fetch(`${srv.url}/a/${id}/files/project/${f}`); return r.ok ? r.text() : null; } };
}
let tabs = 0;
async function open(id) {
  const p = { name: `tab${++tabs}`, client: `tab-${tabs}`, told: [], noted() {}, session: memory(), fetch: (u, o) => fetch(srv.url + u, o) };
  p.toast = (m) => { p.told.push(String(m)); return { remove() {} }; };
  p.get = async (u) => { const r = await p.fetch(`/api/artifacts/${id}/${u}`); if (!r.ok) throw new Error(String(r.status)); return r.json(); };
  p.queue = { fetch: p.fetch, storage: memory(), wait: () => 5, timeout: () => 3000, openNow: async () => new Set() };
  const on = DESIGN.open({ id, K: DESIGN, R: () => 0.5, say() {} }, p);
  await on.start();
  p.saved = () => until(() => !on.busy());
  return Object.assign(on, { p, told: p.told, saved: p.saved });
}

for (const [what, late, del, has] of [
  ["a note's words", { op: "note.update", id: "n1", set: { text: "kiwi late" } }, () => ({ op: "note.remove", id: "n1" }), (c) => c.notes.n1?.text === "kiwi late"],
  ["words in an artboard", { op: "board.html", file: "one.dc.html", html: html("fig late") }, () => DESIGN.removeBoard("one.dc.html", html("fig")), (c, f) => !!c.boards["one.dc.html"] && f["one.dc.html"] === html("fig late")],
  ["a note on a page", { op: "note.add", id: "n9", note: note("late", 400, { page: "p2" }) }, (c) => DESIGN.removePage(c, "p2", { "two.dc.html": html("grape") }), (c) => c.notes.n9?.text === "late" && c.notes.n2?.text === "plum"],
  ["words in a note on a page", { op: "note.update", id: "n2", set: { text: "plum late" } }, (c) => DESIGN.removePage(c, "p2", { "two.dc.html": html("grape") }), (c) => c.notes.n2?.text === "plum late"],
  ["words in an artboard on a page", { op: "board.html", file: "two.dc.html", html: html("grape late") }, (c) => DESIGN.removePage(c, "p2", { "two.dc.html": html("grape") }), (c, f) => c.boards["two.dc.html"]?.page === "p2" && f["two.dc.html"] === html("grape late")],
]) test(`${what}, put there while it is deleted elsewhere: said, and Undo brings it back`, async () => {
  const d = await design(), P = await open(d.id), all = async () => [await d.now(), { "one.dc.html": await d.file("one.dc.html"), "two.dc.html": await d.file("two.dc.html") }];
  await d.theirs(late);
  assert.ok(P.commit([del(P.S.data)], { html: { "one.dc.html": html("fig"), "two.dc.html": html("grape") } }));
  await P.saved();
  assert.ok(!has(...await all()), "it went");
  assert.equal(P.told.length, 1, P.told.join(" | "));
  assert.match(P.told[0], /went with .*since.*Undo brings it back/);
  P.undo();
  await P.saved();
  assert.ok(has(...await all()), JSON.stringify(await all()));
  P.stop();
});

test("nothing new on it: deleted without a word", async () => {
  const d = await design(), P = await open(d.id);
  P.commit([DESIGN.removePage(P.S.data, "p2", { "two.dc.html": html("grape") }), DESIGN.removeBoard("one.dc.html", html("fig")), { op: "note.remove", id: "n1" }]);
  await P.saved();
  assert.deepEqual(P.told, []);
  assert.deepEqual(Object.keys((await d.now()).notes), []);
  P.stop();
});

test("an edit saved right after somebody else's that this page hasn't heard of: it reads theirs", async () => {
  const d = await design(), P = await open(d.id);
  await d.theirs({ op: "note.add", id: "n7", note: note("theirs", 500) });
  P.commit([{ op: "note.update", id: "n1", set: { x: 40 } }]);
  await P.saved();
  assert.equal(P.S.data.notes.n7?.text, "theirs");
  P.stop();
});

test("... and while that can't be read, it knows it isn't up to date, so the next look reads it (the hosted site's)", async () => {
  const d = await design(), P = await open(d.id), { fetch: real } = P.p;
  const rev = P.S.rev;
  await d.theirs({ op: "note.add", id: "n7", note: note("theirs", 500) });
  P.p.fetch = async (u, o) => { if (!o?.method) throw new TypeError("fetch failed"); return real(u, o); };
  P.commit([{ op: "note.update", id: "n1", set: { x: 40 } }]);
  await P.saved();
  assert.equal(P.S.rev, rev);
  P.p.fetch = real;
  await P.poll("later");
  assert.equal(P.S.data.notes.n7?.text, "theirs");
  P.stop();
});

for (const [what, asked, then] of [["loaded again meanwhile", 1, 2], ["not loaded when they were put there", NaN, 1], ["loaded, and gone from the view by then", 1, NaN]])
  test(`words put in an artboard while the server is away, ${what}: once they are in, the artboard is drawn again, as it may show it without them`, async (t) => {
    let away = true, asks = asked;
    const S = { data: normalize({ v: 2 }), server: normalize({ v: 2 }), rev: "a", waiting: new Set(), ackSeq: 0, pageId: "p1" }, drawn = [];
    const save = createDesignSave({ S, id: "x", client: "tab", toast() {}, commit() {}, reload: async () => {}, read: async () => html("fig"), saved: (f) => drawn.push(...f), asks: () => asks,
      queue: { storage: memory(), wait: () => 5, openNow: async () => new Set(), fetch: async () => { if (away) throw new TypeError("fetch failed"); return { ok: true, status: 200, json: async () => ({ rev: "b", prev: "a", seq: 1, results: [{}] }) }; } } });
    t.after(() => save.Q.stop());
    const r = await save.writeBoard("one.dc.html", html("fig mine"), textHash(html("fig")));
    assert.ok(r.ok);
    assert.deepEqual(drawn, []);
    asks = then;
    away = false;
    await until(() => !save.Q.size);
    assert.deepEqual(drawn, ["one.dc.html"]);
  });

test("words put in an artboard while the server is away, and an agent wrote in it meanwhile: both are in, and it is drawn again with them", async (t) => {
  let away = true, now = html("fig").replace("</h1>", "</h1><p>plum</p>");
  const from = now, sent = [], drawn = [], S = { data: normalize({ v: 2 }), server: normalize({ v: 2 }), rev: "a", waiting: new Set(), ackSeq: 0, pageId: "p1" };
  const save = createDesignSave({ S, id: "x", client: "tab", toast() {}, commit() {}, reload: async () => {}, read: async () => now, saved: (f) => drawn.push(...f), asks: () => 1,
    queue: { storage: memory(), wait: () => 5, openNow: async () => new Set(), fetch: async (_, { body }) => {
      if (away) throw new TypeError("fetch failed");
      const j = JSON.parse(body), [op] = j.ops || j.batches[0]?.ops || [];
      if (!op) return { ok: true, status: 200, json: async () => ({ results: [] }) };      // (is the line back?)
      if (op.base !== textHash(now)) return { ok: false, status: 409, json: async () => ({ error: "the artboard changed since" }) };
      now = op.html; sent.push(now);
      return { ok: true, status: 200, json: async () => ({ rev: "b", prev: "a", seq: 1, results: [{}] }) };
    } } });
  t.after(() => save.Q.stop());
  await save.boardText("one.dc.html");
  await save.writeBoard("one.dc.html", from.replace("fig", "fig mine"), textHash(from));
  now = from.replace("plum", "plum theirs");
  away = false;
  await until(() => !save.Q.size && drawn.length);
  assert.equal(now, from.replace("fig", "fig mine").replace("plum", "plum theirs"));
  assert.ok(drawn.includes("one.dc.html"));
});

test("an artboard closed while typing a second text and the first is still being written: both go, the second on top of the first", async () => {
  const S = { data: normalize({ v: 2 }), server: normalize({ v: 2 }), rev: "a", waiting: new Set(), ackSeq: 0, pageId: "p1" }, sent = [];
  const save = createDesignSave({ S, id: "x", client: "tab", toast() {}, commit() {}, reload: async () => {}, read: async () => html("fig"),
    queue: { storage: memory(), openNow: async () => new Set(), fetch: (_, { body }) => { sent.push(JSON.parse(body)); return new Promise(() => {}); } } });
  const from = "<body><h1>fig</h1><p>plum</p></body>", first = from.replace("fig", "fig pie"), both = first.replace("plum", "plum jam");
  save.writeBoard("one.dc.html", first, textHash(from));
  // (inspect.js saveDraftNow: every text typed and not written yet, on the artboard as it was)
  save.writeBoard("one.dc.html", both, textHash(from), { keepalive: true, typed: { from, edits: [{ path: [0], tag: "h1", text: "fig pie" }, { path: [1], tag: "p", text: "plum jam" }] } });
  save.Q.leave();
  assert.deepEqual(sent.at(-1).batches.map((b) => [b.ops[0].html, b.ops[0].base]), [[first, textHash(from)], [both, textHash(first)]]);
  save.Q.stop();
});

test("Redo of words typed in a note after somebody else wrote in it: theirs stay, once", () => {
  let c = normalize({ v: 2, pages: [{ id: "p1", name: "One" }], boards: {}, notes: { n1: note("plan", 0) } });
  const mine = [withWas(c, { op: "note.update", id: "n1", set: { text: "plan mine" } })], back = invertOps(c, mine);
  c = applyEdits(c, mine).canvas;
  c = applyEdits(c, [undoOp(back, mine)]).canvas;
  c = applyEdits(c, [{ op: "note.update", id: "n1", set: { text: "plan theirs" } }]).canvas;
  c = applyEdits(c, [undoOp(mine, back)]).canvas;
  assert.equal(c.notes.n1.text, "plan theirs mine");
});

test("what a page shows of a page of it", () => {
  const c = normalize({ v: 2, pages: [{ id: "p1", name: "One" }], boards: { "a.dc.html": entry("A") }, notes: { n1: note("kiwi", 0), l: { kind: "arrow", page: "p1", x: 0, y: 0, x2: 9, y2: 9, label: "to" } } });
  assert.deepEqual(shownOn(c, "p1", { "a.dc.html": "h" }), { "n:n1": "kiwi", "n:l": "to", "b:a.dc.html": "h" });
});

test("what an earlier visit left and the server refuses, while the design can't be read: said, and words for an artboard wait for the next visit", async () => {
  const d = await design(), storage = memoryStorage();
  const kept = [{ op: "note.update", id: "gone", set: { text: "my note" } }], words = [{ op: "board.html", file: "one.dc.html", html: html("fig mine"), base: "0123456789abcdef" }];
  storage.setItem(`oa-unsaved:${d.id}:tab-gone`, JSON.stringify({ at: 1, batches: [{ id: "bearlier1", ops: kept }, { id: "bearlier2", ops: words }] }));
  const opened = [];
  await assert.rejects(openDesign(srv.url, d.id, { storage, net: (r) => { opened.push(r); return r.method === "GET" && /\/canvas(\?|$)/.test(r.url) ? "down" : "up"; } }));
  const told = globalThis.document.querySelectorAll(".toast").map((t) => t.textContent).join(" | ");
  assert.match(told, /A change from your last visit couldn't be saved/);
  assert.equal(await d.file("one.dc.html"), html("fig"));
  const p = await openDesign(srv.url, d.id, { storage });
  await until(async () => Object.keys((await d.now()).boards).length === 3);
  const beside = Object.keys((await d.now()).boards).find((f) => /^yours-/.test(f));
  assert.match(await d.file(beside), /fig mine/);
  await until(() => p.toasts().some((t) => /Your words are on an artboard beside it/.test(t)));
  p.closed = true;
});

for (const [what, theirs] of [["the page reads it all again (its connection is back)", null], ["an agent changes other words in it", "pear and plum"]]) test(`words typed in an artboard, and while they are being saved ${what}: the artboard shows them once they are in`, async () => {
  const d = await design(), two = (a, b) => `<!doctype html><html><body><h1>${a}</h1><p>${b}</p></body></html>`;
  await d.theirs({ op: "board.html", file: "one.dc.html", html: two("fig", "pear") });
  const p = await openDesign(srv.url, d.id), I = p.D.inside, win = () => p.all("iframe").find((f) => f.contentWindow?.src?.includes("one.dc.html"))?.contentWindow;
  await until(() => win() && p.D.frameReady("one.dc.html"));
  await p.in(() => I.select("one.dc.html", [0]));
  p.in(() => I.editText());
  await until(() => win().editing);
  p.in(() => win().type("fig jam"));
  let go;
  const held = new Promise((r) => { go = r; });
  p.net = (r) => (r.method === "POST" && /canvas\/ops/.test(r.url) ? held : "up");
  win().blur();
  await until(() => p.requests.some((r) => r.method === "POST" && /fig jam/.test(r.body)));
  if (theirs) {
    await d.theirs({ op: "board.html", file: "one.dc.html", html: two("fig", theirs) });
    p.in(() => p.design.onChange("project/canvas.json", { client: "agent", files: ["project/one.dc.html"] }));
  } else await p.in(() => p.design.refresh());
  await sleep(100);
  go();
  await until(async () => (await d.file("one.dc.html")) === two("fig jam", theirs || "pear"));
  await until(() => win()?.shown([0]) === "fig jam" && win().shown([1]) === (theirs || "pear"));
  p.closed = true;
});

for (const [what, kept] of [["its first look at the artboards is slow", null], ["an earlier visit's edit can't be saved yet, so that look waits", [{ op: "note.update", id: "n1", set: { x: 40 } }]]]) test(`on the hosted site, an artboard somebody writes in right after it is drawn, as the design opens and ${what}: it is drawn again`, async () => {
  const d = await design(), storage = memoryStorage(), win = () => p.all("iframe").find((f) => f.contentWindow?.src?.includes("one.dc.html"))?.contentWindow;
  if (kept) storage.setItem(`oa-unsaved:${d.id}:tab-gone`, JSON.stringify({ at: 1, batches: [{ id: "bearlier1", ops: kept }] }));
  let go;
  const held = new Promise((r) => { go = () => r("up"); });
  const p = await openDesign(srv.url, d.id, { storage, hosted: true, net: (r) => (kept && r.method === "POST" && /canvas\/ops/.test(r.url) ? "down" : !kept && /files\?times=1/.test(r.url) ? held : "up") });
  await until(() => win() && p.D.frameReady("one.dc.html") && win().shown([0, 0]) === "fig");
  await d.theirs({ op: "board.html", file: "one.dc.html", html: html("fig late") });
  go();
  if (kept) { p.net = "up"; p.fire("online"); }
  await until(() => !p.D.S.pending.length);
  await until(async () => { await p.in(() => p.design.refreshIfChanged(1)); return win()?.shown([0, 0]) === "fig late"; });
  p.closed = true;
});
