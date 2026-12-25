// A comment, a reply or a chat message whose answer never came waits in this browser and goes by itself: it is there
// once, also sent by the page opened anew; and the words of a chat message not sent yet stay when the panel or the page
// is closed.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";

const { document } = makeWindow();
const realFetch = fetch, kept = new Map(), realTimeout = setTimeout;
let S, net = "ok", arrived = null;
Object.assign(globalThis, {
  document, window: { addEventListener() {} }, location: { hash: "", origin: "http://x", pathname: "/a/x", search: "" }, history: { replaceState() {} },
  matchMedia: () => ({ matches: false, addEventListener() {} }), setInterval: () => 0,
  setTimeout: (fn, ms, ...a) => { const t = realTimeout(fn, ms, ...a); t.unref?.(); return t; },
  localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) },
  fetch: async (url, { signal, ...o } = {}) => {
    if (net === "down") throw new TypeError("fetch failed");
    const r = await realFetch(S.url + url, o);
    if (net === "closing" && o.method === "POST") { await r.text(); arrived?.(); return new Promise(() => {}); }
    if (net === "lost" && o.method === "POST") { await r.text(); throw new TypeError("fetch failed"); }
    return r;
  },
});
document.body.innerHTML = '<button id="chat-btn"></button>';
Object.assign(Object.getPrototypeOf(document.body), { focus() {}, setSelectionRange() {} });
const { createThreads } = await import("../viewer/threads.js");
const { initChat } = await import("../viewer/chat.js");
let id;
before(async () => {
  S = await startServer({ watch: false });
  id = (await (await realFetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "design", title: "T" }) })).json()).id;
});
after(async () => { await S.stop(); });
const there = async () => (await (await realFetch(`${S.url}/api/artifacts/${id}/comments`)).json()).threads;

const waits = () => [...kept.keys()].some((k) => /outbox/.test(k));

test("a comment and a reply whose answer was lost wait, and go by themselves once: also from the page opened anew", async () => {
  let T = createThreads(id);
  const body = { text: "Move this", anchor: { x: 5, y: 6 }, page: null };
  net = "lost";
  const w = await T.create(body);
  assert.ok(w.waiting && T.comments().some((t) => t.id === w.id), "shown at once, as waiting");
  assert.ok(waits());
  T = createThreads(id);
  net = "ok";
  await T.load();
  await T.flush();
  assert.equal((await there()).length, 1, "it had got there: once");
  assert.equal(waits(), false);
  const t = T.comments()[0];
  assert.ok(!t.waiting);
  net = "lost";
  const r = await T.reply(t.id, "Yes");
  assert.equal(r.messages.at(-1).waiting, true);
  net = "ok";
  await T.flush();
  assert.deepEqual((await there())[0].messages.map((m) => m.text), ["Move this", "Yes"]);
  await T.reply(t.id, "Yes");                       // the same words on purpose
  assert.equal((await there())[0].messages.length, 3);
  assert.equal(waits(), false);
});

test("the same short reply as one whose answer was lost, after someone went on in the thread, is a new one", async () => {
  const T = createThreads(id);
  net = "ok";
  const t = await T.create({ text: "Is this right?", anchor: { x: 1, y: 1 }, page: null });
  net = "lost";
  await T.reply(t.id, "Yes");
  net = "ok";
  await realFetch(`${S.url}/api/artifacts/${id}/comments/${t.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Ready to ship?", as: "agent", name: "A" }) }).then(async (r) => assert.ok(r.ok, await r.text()));
  await T.load();
  await T.flush();
  await T.reply(t.id, "Yes");
  assert.deepEqual((await there()).find((x) => x.id === t.id).messages.map((m) => m.text), ["Is this right?", "Yes", "Ready to ship?", "Yes"]);
});

test("a page closed while a comment or a reply is on its way: the next visit finds it there, and no draft of it", async () => {
  const { draftStore } = await import("../viewer/comment-drafts.js"), drafts = draftStore(id), n = (await there()).length;
  const sending = async (go) => { const got = new Promise((r) => { arrived = r; }); net = "closing"; go(); await got; net = "ok"; };
  const anchor = { board: "Home.dc.html", x: 5, y: 6, cx: 105, cy: 206 };
  drafts.set("new", { anchor, page: null, text: "Too tight " });
  await sending(() => createThreads(id).create({ text: "Too tight", anchor: { ...anchor, inside: ["Button"] }, page: null }));
  let T = createThreads(id);
  await T.load();
  assert.equal(drafts.get("new"), null);
  const t = T.comments().find((x) => x.messages[0].text === "Too tight");
  drafts.set(`reply:${t.id}`, "All of it");
  await sending(() => T.reply(t.id, "All of it"));
  T = createThreads(id);
  await T.load();
  assert.equal(drafts.get(`reply:${t.id}`), null);
  assert.equal((await there()).length, n + 1);
  // another comment's draft, with the same words somewhere else, stays
  drafts.set("new", { anchor: { ...anchor, x: 300 }, page: null, text: "Too tight" });
  await T.load();
  assert.ok(drafts.get("new"));
  drafts.set("new", null);
});

test("a comment on an area sent again while it waits is there once, also when the page has read meanwhile what is in the area", async () => {
  const T = createThreads(id), n = (await there()).length, anchor = { board: "Home.dc.html", x: 1, y: 2, w: 30, h: 40 };
  net = "lost";
  await T.create({ text: "Roomier", anchor, page: null });
  net = "ok";
  await T.create({ text: "Roomier", anchor: { ...anchor, inside: ["Heading"] }, page: null });
  await T.flush();
  assert.equal((await there()).length, n + 1);
  assert.equal(waits(), false);
});

test("a chat message not sent yet is in the box again after Escape and on the next visit", async () => {
  const open = async () => { const c = initChat(createThreads(id)); c.open(); return c; };
  const box = () => document.querySelector("#chat-panel textarea");
  const ev = (type, o = {}) => ({ type, bubbles: true, preventDefault() {}, stopPropagation() {}, ...o });
  let c = await open();
  box().value = "Make the header";
  box().dispatchEvent(ev("input"));
  box().dispatchEvent(ev("keydown", { key: "Escape" }));
  assert.equal(box(), null);
  c.open();
  assert.equal(box().value, "Make the header");
  c.close();
  c = await open();
  assert.equal(box().value, "Make the header");
  net = "down";
  document.querySelector("#chat-panel .c-send").dispatchEvent(ev("click"));
  for (let i = 0; i < 100 && box().value; i++) await new Promise((r) => realTimeout(r, 10));
  assert.equal(box().value, "", "with no connection it waits, shown in the chat, not in the box");
  assert.match(document.querySelector("#chat-panel").textContent, /Waiting for the connection[\s\S]*Make the header[\s\S]*goes by itself/);
  assert.equal((await there()).filter((t) => t.kind === "chat").length, 0);
  net = "ok";
  await createThreads(id).flush();
  assert.equal((await there()).filter((t) => t.kind === "chat").length, 1);
  assert.equal(waits(), false);
  c.close(); c.open();
  assert.equal(box().value, "");
});

test("the chat says that a message waits for the agent, until the agent answered; closed from inside, its button has the focus", async () => {
  const T = createThreads(id), c = initChat(T, { title: () => "Bed plan" }), panel = () => document.querySelector("#chat-panel"), btn = document.querySelector("#chat-btn");
  panel()?.remove();      // the test before's
  const t = await T.create({ kind: "chat", text: "Make it blue" });
  c.open();
  assert.match(panel().textContent, /Make it blue[\s\S]*Waiting for your agent/);
  assert.match(panel().textContent, /Read the chat on ‘Bed plan’ in OpenRender\.[\s\S]*Copy/, "what to tell it, naming the render, to copy");
  await realFetch(`${S.url}/api/artifacts/${id}/comments/${t.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Done", as: "agent", name: "Codex" }) });
  await T.load();
  assert.match(panel().textContent, /Done/);
  assert.doesNotMatch(panel().textContent, /Waiting for your agent/);
  let focused = null;
  btn.focus = () => { focused = btn; };
  Object.defineProperty(document, "activeElement", { get: () => panel()?.querySelector("textarea") || null, configurable: true });
  c.close();
  assert.equal(focused, btn);
  // An answer that comes with the panel closed marks the button, also on the next visit, until it is opened.
  const answer = (text) => realFetch(`${S.url}/api/artifacts/${id}/comments/${t.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, as: "agent", name: "Codex" }) });
  assert.ok(!btn.classList.contains("has-new"), "the last one was read");
  await answer("And the header");
  await T.load();
  assert.ok(btn.classList.contains("has-new"));
  assert.match(btn.getAttribute("aria-label"), /a new answer/);
  const T2 = createThreads(id), c2 = initChat(T2);
  await T2.load();
  assert.ok(btn.classList.contains("has-new"));
  c2.open();
  assert.ok(!btn.classList.contains("has-new"));
  panel().remove();
});
