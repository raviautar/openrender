// What a page does with an edit the server didn't take because nobody is signed in or nobody answered (viewer/save-wait.js):
// words typed in a design's board (viewer/inspect.js) against a real server behind a fetch that can be signed out, away,
// or lose an answer.

import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as B from "../viewer/board-source.js";
import { startServer } from "./helpers.mjs";
import { jsonFrom } from "../viewer/save-wait.js";
import { makeWindow } from "./fake-dom.mjs";

const SIGNIN = "<!doctype html><html><head><title>Sign in</title></head><body><main><h1>Hey there</h1><p>Sign in or make a free account.</p></main></body></html>";
const FILE = "Home.dc.html", PAGE = "<!doctype html><html><head></head><body><h1>Title</h1><p>old words</p></body></html>";
const real = globalThis.fetch;
let srv, initInspect, wait, net = null, quick = false;
const listeners = new Map();
const fire = (t, e = {}) => { for (const fn of listeners.get(t) || []) fn(e); };

before(async () => {
  srv = await startServer();
  const { win } = makeWindow();
  const overlay = win.document.createElement("div");
  overlay.id = "overlay";
  win.document.body.appendChild(overlay);
  win.document.visibilityState = "visible";
  globalThis.document = win.document;
  globalThis.window = globalThis;
  globalThis.addEventListener = (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); };
  const timer = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => { const t = timer(fn, quick && ms >= 8000 && ms <= 60000 ? 30 : ms, ...a); if (ms > 60000) t.unref(); return t; };   // a message that stays doesn't hold the test
  globalThis.innerWidth = 1200;
  globalThis.innerHeight = 800;
  // net(url, options, go): what stands between the page and the server now.
  globalThis.fetch = (u, o) => { const url = new URL(u, srv.url).href, go = () => real(url, o); return net ? net(url, o || {}, go) : go(); };
  ({ initInspect } = await import("../viewer/inspect.js"));
  wait = await import("../viewer/save-wait.js");
});
after(async () => { globalThis.fetch = real; await srv.stop(); });
beforeEach(() => { net = null; for (const t of document.querySelectorAll(".toast")) t.remove(); });

const json = (status, body) => new Response(JSON.stringify(body), { status });
// The hosted site with nobody signed in: the API says so, a file's address goes on to the sign-in page.
const signedOut = async (url) => {
  if (new URL(url).pathname.startsWith("/api/")) return json(401, { error: "You're signed out. Sign in again to save your changes.", signedOut: true });
  const r = new Response(SIGNIN);
  Object.defineProperties(r, { redirected: { value: true }, url: { value: srv.url + "/signin?next=x" } });
  return r;
};
const otherAccount = async () => json(404, { error: `no artifact ${made}` });
const noAnswer = async () => { throw new TypeError("Failed to fetch"); };

let made = null;
async function open({ ready = () => true } = {}) {
  const post = async (p, body) => (await real(srv.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const id = made = (await post("/api/artifacts", { type: "design" })).id;
  const page = (await (await real(`${srv.url}/api/artifacts/${id}/canvas`)).json()).canvas.pages[0].id;
  await post(`/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: FILE, entry: { page, x: 0, y: 0, w: 400, h: 400, title: "Home" }, html: PAGE }] });
  const steps = [], undos = [], reloads = [], frames = [];
  const heard = [], drawn = [], kept = [];
  let asked = 0;
  const win = {
    postMessage(m) {
      heard.push(m.type === "type" ? m.keys.join("") : m.type);
      const n = m.type === "info" ? B.nodeAt(B.parse(PAGE), m.path) : null;
      const data = m.type === "hit" ? [1] : m.type === "info" ? n && { path: m.path, tag: n.tag, rect: { x: 0, y: 0, w: 100, h: 30 }, style: "", leaf: true, text: "", cs: {}, parent: null, inherited: [], attrs: {}, kids: 0 } : m.type === "edit" ? true : null;
      setTimeout(() => fire("message", { data: { source: "oa-board", type: "reply", req: m.req, data, board: FILE }, source: win }), 0);
    },
  };
  const el = document.createElement("div");
  const stage = document.createElement("div");
  stage.focus = () => {};
  const D = {
    id, CLIENT: "page-" + id, canvas: { boards: { [FILE]: { x: 0, y: 0, w: 400, h: 400, page } } }, pageId: page, z: 1, stage, hooks: {},
    on: (t, fn) => { if (t === "frame") frames.push(fn); }, pinFrame() {}, frameReady: ready, frameWindow: () => win, boardUrl: (f) => `/a/${id}/files/project/${f}`,
    item: () => ({ el, frame: { focus() {} } }), toScreen: (x, y) => ({ x, y }), toWorld: (x, y) => ({ x, y }), pageOf: (b) => b.page,
    record: (s, label) => { steps.push(label); undos.push(s); }, reloadFrame: (f) => reloads.push(f),
    frameAsks: () => asked, drawAgain: () => drawn.push([...steps]),
    keepWords: (...a) => kept.push(a),
  };
  const insp = initInspect(D);
  await insp.select(FILE, [1]);
  return {
    insp, steps, undos, reloads, heard, drawn, kept, loadsAgain: () => { asked++; },
    type: (path, text, more = {}) => fire("message", { data: { source: "oa-board", type: "edited", board: FILE, path, text, changed: true, ...more }, source: win }),
    loaded: () => { for (const fn of frames) fn(FILE); },
    saved: async () => (await real(`${srv.url}/a/${id}/files/project/${FILE}`)).text(),
    agent: (html) => post(`/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: FILE, html }] }),
  };
}
// Taken, and never answered: it ends only when the page itself gives it up.
const silent = (_, o) => new Promise((_, no) => o.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" }))));
const toasts = () => document.querySelectorAll(".toast").map((t) => t.textContent);
async function until(what, why) { for (let i = 0; i < 300; i++) { if (await what()) return; await new Promise((r) => setTimeout(r, 10)); } assert.fail(why); }
const asks = () => { let asked = false; fire("beforeunload", { preventDefault() { asked = true; } }); return asked; };
const isWaiting = () => until(() => toasts().some((t) => /kept here/.test(t)), "it says the words are kept");

for (const [what, away, says] of [["nobody is signed in", signedOut, /^Not saved yet: You're signed out/], ["another account is signed in", otherAccount, /can't be opened right now/], ["nobody answers", noAnswer, /can't be reached/]]) {
  test(`words typed in a board while ${what} stay, say so once, and are saved in order on the way back`, async () => {
    const p = await open();
    net = away;
    p.type([1], "words one");
    await isWaiting();
    p.type([0], "words two");
    await new Promise((r) => setTimeout(r, 1200));      // tried again meanwhile
    assert.equal(toasts().length, 1, "told once");
    assert.match(toasts()[0], says);
    assert.ok(asks(), "leaving the page asks first");
    assert.deepEqual(p.reloads, [], "the words stay on the screen");
    assert.match(await p.saved(), /old words/);
    net = null;
    fire(what === "nobody answers" ? "online" : "visibilitychange");
    for (const fn of document._listeners.get("visibilitychange") || []) fn({});
    await until(() => p.steps.length === 2, "both are saved");
    assert.match(await p.saved(), /<h1>words two<\/h1><p>words one<\/p>/);
    assert.deepEqual(toasts(), ["Saved. Your changes are all in."]);
    assert.ok(!asks(), "nothing waits");
    assert.deepEqual(p.reloads, []);
  });
}

test("a board loaded again while two typed words wait is drawn again once both are saved, not with the first alone", async () => {
  const p = await open();
  net = noAnswer;
  p.type([1], "words one");
  await isWaiting();
  p.type([0], "words two");
  p.loadsAgain();      // (he looked at another slide and came back)
  net = null;
  fire("online");
  await until(() => p.steps.length === 2, "both are saved");
  await p.insp.settled();
  assert.deepEqual(p.drawn, [["Edit text", "Edit text"]]);
});

test("the sign-in page is never read as a board: what is written is the board with the words in it", async () => {
  const p = await open(), sent = [];
  // Only files go to the sign-in page: the write itself would be taken.
  net = async (url, o, go) => { if (url.includes("/files/")) return signedOut(url); sent.push(o.body); return go(); };
  p.type([1], "words");
  await isWaiting();
  assert.deepEqual(sent, []);
  net = null;
  fire("online");
  await until(() => p.steps.length === 1, "saved");
  assert.match(await p.saved(), /<h1>Title<\/h1><p>words<\/p>/);
  // The board loaded again, so the page reads it before it writes.
  p.loaded();
  net = signedOut;
  p.type([1], "more words");
  await isWaiting();
  assert.deepEqual(p.reloads, []);
  net = null;
  fire("online");
  await until(() => p.steps.length === 2, "saved too");
  assert.match(await p.saved(), /<p>more words<\/p>/);
});

test("an edit whose answer was lost is in once, and the page knows it is saved", async () => {
  const p = await open();
  let lose = true;
  net = async (url, o, go) => { const r = await go(); if (o.method === "POST" && lose) { lose = false; throw new TypeError("Failed to fetch"); } return r; };
  p.type([1], "words");
  await until(() => p.steps.length === 1, "saved");
  assert.match(await p.saved(), /<h1>Title<\/h1><p>words<\/p>/);
  assert.deepEqual(p.reloads, []);
});

test("what someone else wrote while the words waited stays", async () => {
  const p = await open();
  net = signedOut;
  p.type([1], "words");
  await isWaiting();
  await p.agent(PAGE.replace("Title", "An agent's title"));
  p.loaded();
  net = null;
  fire("online");
  await until(() => p.steps.length === 1, "saved");
  assert.match(await p.saved(), /<h1>An agent's title<\/h1><p>words<\/p>/);
  assert.deepEqual(p.reloads, [FILE], "the board that loaded without the words loads again");
});

test("an edit the server refuses for what it says is not kept", async () => {
  const p = await open();
  net = async (url, o, go) => (o.method === "POST" ? json(400, { error: "op 1 (board.html): too big" }) : go());
  p.type([1], "words");
  await until(() => p.reloads.length, "the board goes back to what is saved");
  assert.match(toasts()[0], /^Not saved: .*too big/);
  assert.ok(!asks());
});

test("a change to the board's elements is not taken a second time while one waits", async () => {
  const p = await open();
  net = signedOut;
  const first = p.insp.commitEdits(FILE, [{ op: "remove", path: [0] }], "Delete");
  await isWaiting();
  assert.equal(await p.insp.commitEdits(FILE, [{ op: "remove", path: [0] }], "Delete"), null);
  net = null;
  fire("online");
  assert.ok(await first);
  assert.match(await p.saved(), /<body><p>old words<\/p><\/body>/);
});

test("undo in an artboard that can't be read or written now says why and stays to be done again; one that changed, or is gone, doesn't", async () => {
  const p = await open();
  p.type([1], "new words");
  await until(() => p.steps.length === 1, "saved");
  const [s] = p.undos, said = () => { const t = toasts(); for (const x of document.querySelectorAll(".toast")) x.remove(); return t; };
  net = async (url, o, go) => (/files/.test(url) ? json(418, {}) : go());
  assert.equal(await s.undo(), "kept");
  assert.deepEqual(said(), ["Couldn't read the artboard just now (418)"]);
  net = async (url, o, go) => (/files/.test(url) ? json(404, { error: "not found" }) : go());
  assert.equal(await s.undo(), false);
  assert.equal(said().length, 1);
  net = null;
  await p.agent(PAGE.replace("<p>old words</p>", ""));
  assert.equal(await s.undo(), false);
  assert.deepEqual(said(), ["Can't undo that: the element changed since"]);
  await p.agent(PAGE.replace("old", "new"));
  assert.equal(await s.undo(), true);
  assert.match(await p.saved(), /<p>old words<\/p>/);
});

test("which answers mean later and which mean no", () => {
  for (const s of [undefined, 0, 401, 408, 429, 500, 503]) assert.ok(wait.isLater(s, ""), String(s));
  for (const s of [400, 403, 404, 409, 413]) assert.ok(!wait.isLater(s, "no"), String(s));
  assert.ok(wait.isLater(404, "no artifact abc"));
  assert.ok(!wait.isLater(500, "", 5), "a server that keeps breaking on it is not asked forever");
  // What the server said itself counts: not this edit's doing, or just that.
  assert.ok(wait.isLater(507, "the disk is full", 99, true));
  assert.ok(wait.isLater(502, "", 4, false) && !wait.isLater(502, "", 5, false), "a refusal of what is in it ends");
  assert.ok(wait.isLater(502, "", 99));
  // a server that is down says nothing of its own: asked for as long as it takes; its own words about an edit end it
  assert.ok(wait.isLater(500, "", 99, wait.down(500, null)));
  assert.ok(!wait.isLater(500, "it broke", 5, wait.down(500, { error: "it broke" })));
});

for (const [what, only] of [["the read before it", /\/files\//], ["the save", /canvas\/ops/]]) test(`words typed in a board are said to wait, and saved, when ${what} is never answered`, async () => {
  const p = await open();
  quick = true;
  try {
    net = (url, o, go) => (only.test(url) ? silent(url, o) : go());
    p.type([1], "kept words");
    await isWaiting();
    net = null;
    fire("online");
    await until(() => p.steps.length === 1, "saved once the line is back");
    assert.match(await p.saved(), /kept words/);
  } finally { quick = false; }
});

test("a request: an answer that comes down slowly is read whole, one that goes silent ends without a status", async (t) => {
  const { createServer } = await import("node:http");
  const s = createServer(async (req, res) => {
    if (req.url === "/never") return;
    if (req.url === "/no") { res.writeHead(409); return res.end('{"error":"no"}'); }
    res.write('{"a":"');
    for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 60)); if (req.url === "/stops" && i === 3) return; res.write("xé"); }
    res.end('"}');
  });
  await new Promise((r) => s.listen(0, r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  const get = (p) => jsonFrom(`http://127.0.0.1:${s.address().port}${p}`, { silent: 250, limit: 250 });
  assert.deepEqual(await get("/slow"), { a: "xé".repeat(8) });
  for (const p of ["/never", "/stops"]) await assert.rejects(get(p), (e) => e.status === 0 && /didn't answer/.test(e.message));
  await assert.rejects(get("/no"), (e) => e.status === 409 && e.message === "no");
});

test("an edit given up after a few tries isn't said to be saved", async () => {
  let n = 0;
  await assert.rejects(wait.keepTrying(async () => { if (++n < 3) { setTimeout(() => fire("online"), 5); return { later: "it broke" }; } throw new Error("no"); }), /no/);
  assert.deepEqual([...document.querySelectorAll(".toast")].map((t) => t.textContent).filter((t) => /Saved/.test(t)), []);
  n = 0;
  assert.equal((await wait.keepTrying(async () => { if (++n < 2) { setTimeout(() => fire("online"), 5); return { later: "it broke" }; } return { r: "in" }; })).r, "in");
  assert.ok([...document.querySelectorAll(".toast")].some((t) => /Saved\. Your changes are all in/.test(t.textContent)));
});

test("words typed right after a double-click on an artboard that is still loading go into it once it is in", async () => {
  let there = true;
  const p = await open({ ready: () => there });
  there = false; p.heard.length = 0;
  const going = p.insp.editAt(FILE, { x: 10, y: 10 }, performance.timeOrigin + performance.now());
  for (const key of ["H", "i", "Escape"]) assert.ok(p.insp.takeKey({ key, timeStamp: performance.now(), preventDefault() {} }), "the key is for the words");
  assert.deepEqual(p.heard.filter((m) => m !== "info"), [], "nothing is said to a frame that isn't there");
  there = true;
  p.loaded();
  await going;
  assert.deepEqual(p.heard.filter((m) => m !== "tree" && m !== "info").slice(0, 4), ["H", "i", "Escape", "hit"]);
});

test("a picture put in while nobody answers, or the server is down, waits and goes in once it is back; a real no is an error", async () => {
  const { patient } = await import("../viewer/patience.js"), said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");
  const id = srv.app.store.create({ type: "whiteboard", title: "Bread" }).id, url = `/api/artifacts/${id}/files/assets/loaf.png`, bytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3]).buffer;
  const put = (at = url, limit = 1500) => patient(globalThis.fetch, limit)(at, { method: "PUT", body: bytes, headers: { "content-type": "application/octet-stream" } });
  let n = 0;
  // 1: never answers, 2: a proxy's page, 3: it arrives and the answer is lost, 4: as it should
  net = (u, o, go) => { n++; if (n === 1) return new Promise((_, no) => o.signal.addEventListener("abort", () => no(new DOMException("", "AbortError")))); if (n === 2) return new Response("<h1>502</h1>", { status: 502 }); if (n === 3) return go().then(() => { throw new TypeError("Failed to fetch"); }); return go(); };
  const wake = setInterval(() => fire("online"), 300);
  wake.unref();
  const going = put();
  await until(() => /OpenRender can't be reached\. Your changes are kept here/.test(said()), "it says so");
  const e = { preventDefault() { this.asked = true; } }; fire("beforeunload", e); assert.ok(e.asked, "leaving the page asks first");
  const r = await going;
  assert.ok(r.ok); assert.equal((await r.json()).path, "assets/loaf.png"); assert.equal(n, 4);
  assert.match(said(), /Saved\. Your changes are all in/); assert.doesNotMatch(said(), /can't be reached/);
  assert.deepEqual(new Uint8Array(await (await real(`${srv.url}/a/${id}/files/assets/loaf.png`)).arrayBuffer()), new Uint8Array(bytes));
  n = 0; net = () => { n++; return Response.json({ error: "that's more than fits" }, { status: 413 }); };
  const no = await put(); clearInterval(wake);
  assert.deepEqual([no.status, (await no.json()).error, n], [413, "that's more than fits", 1]);
});

test("words typed in a heading that somebody else changed meanwhile: both people's are in it", async () => {
  const p = await open();
  await p.agent(PAGE.replace("old words", "old words today"));
  p.type([1], "old words and mine");
  await until(() => p.steps.length === 1, "saved");
  assert.match(await p.saved(), /<h1>Title<\/h1><p>old words today and mine<\/p>/);
  assert.deepEqual([toasts(), p.kept, p.reloads], [[], [], [FILE]], "nothing said, and his board shows both");
});
test("where they don't fit, his go beside it, with the artboard as he had it; the other's stay as they are", async () => {
  const p = await open(), theirs = PAGE.replace("old words", "nothing of it");
  await p.agent(theirs);
  p.type([1], "old words, mine");
  await until(() => p.kept.length === 1, "kept");
  assert.deepEqual(p.kept, [[FILE, PAGE.replace("old words", "old words, mine"), PAGE]]);
  assert.equal(await p.saved(), theirs); assert.deepEqual([toasts(), p.steps], [[], []]);
});
test("words with marks are never written over somebody else's: they go beside it", async () => {
  const p = await open(), theirs = PAGE.replace("old words", "old <em>words</em> today");
  await p.agent(theirs);
  p.type([1], "old words, mine", { html: "old <b>words</b>, mine" });
  await until(() => p.kept.length === 1, "kept");
  assert.equal(await p.saved(), theirs); assert.match(p.kept[0][1], /<p>old <b>words<\/b>, mine<\/p>/);
});
test("another element put in where it was: his words follow theirs, and one that is gone keeps them beside it", async () => {
  const p = await open();
  await p.agent(PAGE.replace("<p>", "<p>new above</p><p>"));
  p.type([1], "old words, mine");
  await until(() => p.steps.length === 1, "saved");
  assert.match(await p.saved(), /<p>new above<\/p><p>old words, mine<\/p>/);
  const q = await open(), gone = PAGE.replace("<p>old words</p>", "");
  await q.agent(gone);
  q.type([1], "old words, mine");
  await until(() => q.kept.length === 1, "kept");
  assert.equal(await q.saved(), gone);
});
