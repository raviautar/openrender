// The design page (viewer/design.js) on the fake DOM against a real server: what is edited while the server is away, or
// right before the page goes, is there on the next visit; words written in an artboard that others changed are not lost.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { net, fire, until, realFetch as real } from "./sheet-page.mjs";
import { startServer } from "./helpers.mjs";
import { textHash } from "../viewer/board-source.js";

const BODY = '<header class="subbar"><div class="left"></div><div class="right"></div></header><button id="more-btn"></button><main id="stage"><div id="world"></div><div id="labels"></div><div id="overlay"><div class="marks"></div></div></main><div id="toolbar"></div>'
  + '<div id="zoom"></div><div id="pages"></div><div id="empty"></div><button id="page-button"><span id="page-name"></span><span id="page-count"></span></button><button id="play-btn"></button>'
  + '<ul id="page-list" hidden></ul><div id="zoom-menu" hidden></div><button id="zoom-button"></button><span id="zoom-value"></span><button id="undo"></button><button id="redo"></button>';
const isPost = (o) => o.method === "POST";
const down = () => { throw new TypeError("fetch failed"); };
const html = (a, b = "two") => `<!doctype html><html><body><p>${a}</p><p>keep</p><p>${b}</p></body></html>`;
const doc = globalThis.document;
after(() => setTimeout(() => process.exit(), 50));
const El = doc.createElement("div").constructor;
globalThis.CSS ||= { escape: (t) => t };
globalThis.SVGElement ||= class {};
const box = { getBoundingClientRect: () => ({ width: 10, height: 10 }), childElementCount: 0 };
for (const [k, get] of Object.entries({ firstElementChild() { return this.children[0] ?? null; }, lastElementChild() { return this.children.at(-1) ?? null; }, lastChild() { return this.childNodes.at(-1) ?? box; }, childElementCount() { return this.children.length; } })) if (!(k in El.prototype)) Object.defineProperty(El.prototype, k, { get });
doc.fonts ||= { ready: Promise.resolve(), addEventListener() {} };
doc.body.innerHTML = BODY;
const s = await startServer({ watch: false });
after(() => s.stop());
net.gate = (url, o) => real(url.startsWith("/") ? s.url + url : url, { ...o, signal: undefined });
const call = async (p, body) => { const r = await real(s.url + p, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); return r.json(); };
const page = await import("../viewer/design.js");
const toasts = () => doc.querySelectorAll(".toast").map((t) => t.textContent);
const a = await call("/api/artifacts", { type: "design", title: "D" }), at = `/api/artifacts/${a.id}/canvas`;
await call(`${at}/ops`, { ops: [{ op: "note.add", id: "n1", note: { text: "one", x: 0, y: 0 } }, { op: "board.add", file: "b.dc.html", entry: { x: 400, y: 0, w: 390, h: 400, title: "Home" }, html: html("one") }] });
const there = async () => (await call(at)).canvas;
const file = (f) => real(`${s.url}/a/${a.id}/files/project/${f}`).then((r) => r.text());
const through = (o, url) => real(s.url + url, { ...o, signal: undefined });
const online = () => { net.gate = (url, o) => through(o, url); };
const offline = () => { net.gate = (url, o) => (isPost(o) ? down() : through(o, url)); };

test("what an earlier visit left goes in, and what can't be sent yet shows on the canvas", async () => {
  localStorage.setItem(`oa-unsaved:${a.id}:old`, JSON.stringify({ at: 1, batches: [{ id: "left-0001", ops: [{ op: "note.update", id: "n1", set: { text: "left" } }] }] }));
  offline();
  await page.startDesign({ ...a });
  assert.equal(page.editorApi.S.shown.notes.n1.text, "left");
  online();
  fire("online");
  await until(async () => (await there()).notes.n1.text === "left");
});

test("edits made while the server is away are kept in this browser, and saved when it is back", async () => {
  offline();
  assert.ok(page.editorApi.commit([{ op: "note.add", id: "n2", note: { text: "offline", x: 0, y: 300 } }]));
  await until(() => toasts().some((t) => /can't be reached/.test(t)));
  await until(() => [...Array(localStorage.length).keys()].some((i) => /offline/.test(localStorage.getItem(localStorage.key(i)))));
  online();
  fire("online");
  await until(async () => (await there()).notes.n2?.text === "offline");
  await until(() => toasts().some((t) => /^Saved/.test(t)));
});

test("words written in an artboard while the server is away are put together with an agent's, or go beside it", async () => {
  const D = page.editorApi;
  const was = await D.boardText("b.dc.html");
  offline();
  assert.equal((await D.writeBoard("b.dc.html", html("mine"), textHash(was))).ok, true);
  assert.equal(await D.boardText("b.dc.html"), html("mine"));                 // what comes next is made on it
  await call(`${at}/ops`, { as: "agent", ops: [{ op: "board.html", file: "b.dc.html", html: html("one", "the agent's") }] });
  online();
  fire("online");
  await until(async () => (await file("b.dc.html")) === html("mine", "the agent's"));
  // the same words, both wrote there
  const now = await D.boardText("b.dc.html");
  offline();
  await D.writeBoard("b.dc.html", html("my words", "the agent's"), textHash(now));
  await call(`${at}/ops`, { as: "agent", ops: [{ op: "board.html", file: "b.dc.html", html: html("no, theirs", "the agent's") }] });
  online();
  fire("online");
  await until(async () => Object.keys((await there()).boards).length === 2);
  const beside = Object.entries((await there()).boards).find(([f]) => f !== "b.dc.html");
  assert.equal(beside[1].title, "Home (yours)");
  assert.equal(await file(beside[0]), html("my words", "the agent's"));
  assert.equal(await file("b.dc.html"), html("no, theirs", "the agent's"));
});

test("words typed in an artboard and still on their way are in a copy of it, and in what Undo of its deletion brings back", async () => {
  const D = page.editorApi;
  await call(`${at}/ops`, { ops: [{ op: "board.add", file: "way.dc.html", entry: { x: 900, y: 0, w: 390, h: 400, title: "Way" }, html: html("typed") }] });
  await page.refresh();
  const was = await D.boardText("way.dc.html");
  let go;
  const slow = new Promise((r) => { go = r; });
  net.gate = async (url, o) => { if (isPost(o)) await slow; return through(o, url); };
  const sent = D.writeBoard("way.dc.html", html("typed and more"), textHash(was));
  assert.equal(await file("way.dc.html"), html("typed"), "not there yet");
  const got = await D.boardHtmls(["way.dc.html"]);
  assert.equal(got["way.dc.html"], html("typed and more"));
  assert.ok(D.commit([{ op: "board.remove", file: "way.dc.html", was: { html: textHash(got["way.dc.html"]) } }], { html: got }));
  go();
  await sent;
  await until(async () => !(await there()).boards["way.dc.html"]);
  await until(() => !D.S.pending.length);
  assert.ok(!toasts().some((t) => /went with/.test(t)), toasts().join(" | "));
  D.undo();
  await until(async () => !!(await there()).boards["way.dc.html"]);
  assert.equal(await file("way.dc.html"), html("typed and more"));
  online();
});

test("an artboard pasted a moment ago, its save still on its way: copied, cut or deleted and undone, it has its words", async () => {
  const D = page.editorApi, words = html("pasted");
  let go;
  const slow = new Promise((r) => { go = r; });
  net.gate = async (url, o) => { if (isPost(o)) await slow; return through(o, url); };
  assert.ok(D.commit([{ op: "board.add", file: "new.dc.html", entry: { x: 1400, y: 0, w: 390, h: 400, title: "New" }, html: words }], { html: { "new.dc.html": words } }));
  const got = await D.boardHtmls(["new.dc.html"]);
  assert.equal(got["new.dc.html"], words);
  assert.ok(D.commit([{ op: "board.remove", file: "new.dc.html", was: { html: textHash(words) } }], { html: got }));
  await D.undo();
  assert.equal((await D.boardHtmls(["new.dc.html"]))["new.dc.html"], words, "and again, brought back");
  go();
  await until(() => !D.S.pending.length);
  assert.equal(await file("new.dc.html"), words);
  online();
});

test("on the hosted site, a list of the artboards that couldn't be read as the design opened: those shown are drawn again once it can be", async () => {
  online();
  const D = page.editorApi, drawn = [];
  D.on("boardfile", (f) => drawn.push(f));
  const was = net.gate;
  net.gate = (url, o = {}) => (/files\?times=1/.test(url) ? down() : was(url, o));
  await page.boardsWritten();                                                                              // (artifact.js, as it opens)
  await call(`${at}/ops`, { as: "agent", ops: [{ op: "board.html", file: "b.dc.html", html: html("late", "the agent's") }] });
  net.gate = was;
  await page.refreshIfChanged("d0");
  assert.ok(drawn.includes("b.dc.html"), "drawn again");
  drawn.length = 0;
  await page.refreshIfChanged("d0b");
  assert.deepEqual(drawn, [], "and not every time after that");
});

test("read again every few seconds on the hosted site, the canvas is fetched only once the render changed (refreshIfChanged)", async () => {
  online();
  const was = net.gate;
  let reads = 0;
  net.gate = (url, o = {}) => { if (!isPost(o) && /\/canvas(\?|$)/.test(url)) reads++; return was(url, o); };
  await page.refreshIfChanged("d1");
  const first = reads;
  assert.ok(first >= 1, "the first time it looks");
  for (let i = 0; i < 5; i++) await page.refreshIfChanged("d1");
  assert.equal(reads, first, "the same updatedAt: nothing fetched");
  await call(`${at}/ops`, { as: "agent", ops: [{ op: "note.add", id: "n9", note: { text: "theirs", x: 0, y: 600 } }] });
  await page.refreshIfChanged("d2");
  await until(() => page.editorApi.S.shown.notes.n9);
  assert.ok(reads > first, "another updatedAt: read, and the agent's note shows");
  net.gate = was;
});

test("read again when the connection is back, and an edit goes in while that is under way: the edit stays on the screen", async () => {
  online();
  const D = page.editorApi;
  let go, read = false;
  const slow = new Promise((r) => { go = r; });
  net.gate = async (url, o = {}) => { const r = await through(o, url); if (!read && !isPost(o) && /\/canvas(\?|$)/.test(url)) { read = true; await slow; } return r; };
  const reading = page.refresh();
  await until(() => read);
  assert.ok(D.commit([{ op: "note.update", id: "n1", set: { x: 77 } }]));
  await until(() => !D.S.pending.length);
  go();
  await reading;
  assert.equal(D.S.shown.notes.n1.x, 77);
  online();
});

test("a page name half typed when the page is closed is saved", async () => {
  const first = (await there()).pages[0];
  doc.querySelector("#page-button").dispatchEvent({ type: "click", target: doc.querySelector("#page-button"), stopPropagation() {}, preventDefault() {} });
  const span = doc.querySelector("#page-list li .pname");
  for (const fn of span._listeners?.get("dblclick") || []) fn({ type: "dblclick", target: span, preventDefault() {}, stopPropagation() {} });
  const input = doc.querySelector("#page-list input");
  assert.ok(input, "the name can be typed over");
  input.value = "Checkout";
  fire("pagehide");
  await until(async () => (await there()).pages.find((p) => p.id === first.id).name === "Checkout");
});
