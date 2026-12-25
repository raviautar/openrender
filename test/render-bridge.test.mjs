// The bridge end to end without a browser: the script a render's frame loads (viewer/render-bridge.js), the page's side
// (viewer/render-host.js) and a real server, joined by messages that are copied as a browser copies them. The
// questions to the person are answered by clicking the dialog's buttons.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT, startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { startNotes } from "./fixtures/mcp-http.mjs";

const FIX = path.join(ROOT, "test", "fixtures");
const listeners = { message: new Set(), focus: new Set() };
const { document } = makeWindow();
const realFetch = fetch, realTimeout = setTimeout;
let base = "", seen = [];
const hostWindow = { addEventListener: (t, f) => (listeners[t] ||= new Set()).add(f), removeEventListener: (t, f) => listeners[t]?.delete(f) };
hostWindow.top = hostWindow;
Object.assign(globalThis, {
  document, window: hostWindow, addEventListener: hostWindow.addEventListener, removeEventListener: hostWindow.removeEventListener,
  location: { hash: "", origin: "http://localhost", pathname: "/a/x" }, innerWidth: 1200, innerHeight: 800,
  localStorage: (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })(),
  // (a full address is the server asking a tool server: it runs in this same process)
  fetch: (u, o = {}) => { if (/^https?:/.test(u)) return realFetch(u, o); seen.push([o.method || "GET", u]); return realFetch(base + u, { ...o, headers: { ...o.headers, origin: base } }); },
});
// What the fake DOM has no dialogs for: the question, as its words and its buttons.
const questions = [];
let reply = null;                    // (question) -> "yes" | "once" | "no" | null (leave it open)
const realCreate = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = realCreate(tag);
  if (tag !== "dialog") return el;
  const on = new Map();
  el.addEventListener = (t, f) => { if (!on.has(t)) on.set(t, []); on.get(t).push(f); };
  const fire = (t, e) => { for (const f of on.get(t) || []) f(e); };
  el.close = () => { if (el.open) { el.open = false; fire("close", {}); } };
  el.press = (value, isTrusted = true) => fire("click", { isTrusted, target: { closest: () => ({ value }) } });
  for (const b of [1]) void b;
  el.showModal = () => {
    el.open = true;
    const q = { html: el.innerHTML, text: el.textContent.replace(/\s+/g, " ").trim(), el };
    questions.push(q);
    const a = reply?.(q);
    if (a) realTimeout(() => el.press(a), a === "no" ? 0 : 750);
  };
  return el;
};
const proto = Object.getPrototypeOf(realCreate("button"));
if (!proto.focus) proto.focus = () => {};
// An upload as the page sends it, over fetch.
globalThis.XMLHttpRequest = class {
  upload = {}; headers = {};
  open(method, url) { Object.assign(this, { method, url }); }
  setRequestHeader(k, v) { this.headers[k] = v; }
  abort() { this.stop?.abort(); }
  send(body) {
    this.stop = new AbortController();
    fetch(this.url, { method: this.method, headers: this.headers, body, signal: this.stop.signal }).then(async (r) => { this.status = r.status; this.responseText = await r.text(); this.onload(); }, (e) => (e.name === "AbortError" ? this.onabort() : this.onerror()));
  }
};
const { attachRuntime } = await import("../viewer/render-host.js");

async function setup(t, opts = {}, options = {}, type = "whiteboard") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-fake-"));
  fs.copyFileSync(path.join(FIX, "fake-claude.mjs"), path.join(dir, "claude.mjs"));
  fs.chmodSync(path.join(dir, "claude.mjs"), 0o755);
  fs.writeFileSync(path.join(dir, "servers.json"), JSON.stringify({ mcpServers: { notes: { command: process.execPath, args: [path.join(FIX, "mcp-notes.mjs")] } } }));
  const s = await startServer({ runtimeOptions: { codeOf: () => ({ hash: "h1", author: { name: "<b>Claude</b>", kind: "agent" } }), env: { ...process.env, OPENRENDER_CLAUDE: path.join(dir, "claude.mjs"), OPENRENDER_MCP_SERVERS: path.join(dir, "servers.json") }, ...options } });
  base = s.url; seen = []; questions.length = 0; reply = () => "yes";
  const { id } = await (await realFetch(s.url + "/api/artifacts", { method: "POST", body: JSON.stringify({ type, title: "T", ...(type === "code" ? { kind: "html" } : {}) }) })).json();
  const frame = open(id, opts);
  t.after(async () => { frame.rt.detach(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { ...s, id, dir, ...frame };
}
function open(id, opts = {}) {
  const w = makeWindow();
  if (opts.inKey) w.win.__DASH = { key: opts.inKey };
  const inside = new Set();
  const iframe = { listeners: new Set(), addEventListener(t, f) { this.listeners.add(f); }, removeEventListener(t, f) { this.listeners.delete(f); } };
  const toHost = (data, source = iframe.contentWindow) => realTimeout(() => { for (const f of [...listeners.message]) f({ source, origin: "null", data: structuredClone(data) }); }, 0);
  const parent = { postMessage: (m) => toHost(m) };
  const heard = [];
  iframe.contentWindow = { postMessage: (m) => { const data = structuredClone(m); heard.push(data); realTimeout(() => { for (const f of inside) f({ source: parent, data }); }, 0); } };
  Object.assign(w.win, { parent, Blob, File, Request, Response, ReadableStream, TextEncoder, URL, DOMException, AbortController, btoa, fetch: async () => { throw new Error("blocked by the frame's policy"); } });
  w.win.addEventListener = (t, f) => { if (t === "message") inside.add(f); };
  const rt = attachRuntime(iframe, { id, hash: "h1", title: 'My <img src=x onerror=alert(1)> “app”\u202e', ...opts });
  w.load(path.join(ROOT, "viewer", "render-bridge.js"));
  return { win: w.win, rt, iframe, toHost, heard, inside, parent };
}
const code = (p) => p.then((v) => ({ got: v }), (e) => e.code);

test("claude.complete: one question to the person, then text, pieces, a schema, a file", async (t) => {
  const s = await setup(t);
  const all = await Promise.all([s.win.claude.complete("one"), s.win.claude.complete("two")]);
  assert.deepEqual(all, ["Hello", "Hello"]);
  assert.equal(questions.length, 1, "one question for both");
  const pieces = [];
  await s.win.claude.complete("x", { onText: (p, all) => pieces.push([p, all]) });
  assert.deepEqual(pieces, [["Hel", "Hel"], ["lo", "Hello"]]);
  assert.equal((await s.win.claude.complete("x", { schema: { type: "object", properties: { name: { type: "string" } } } })).name, "Ada");
  await s.win.claude.complete("what is in it?", { files: [new File(["a,b\n1,2"], "data.csv", { type: "text/csv" }), new File(["%PDF-1.7 x"], "a.pdf", { type: "application/pdf" })] });
  const last = JSON.parse(JSON.parse(fs.readFileSync(path.join(s.dir, "log.jsonl"), "utf8").trim().split("\n").at(-1)).stdin).message.content;
  assert.deepEqual(last.map((c) => c.type), ["text", "text", "document", "text"]);
  assert.match(last[0].text, /data\.csv[\s\S]*1,2/);
  assert.equal(await code(s.win.claude.complete("x", { files: [new File(["MZ"], "a.exe", { type: "application/x-msdownload" })] })), "bad_request");
});

test("the question says who and what in our words; a name can't write into it", async (t) => {
  const s = await setup(t);
  await s.win.claude.complete("x");
  const [q] = questions;
  assert.doesNotMatch(q.html, /<img|<b>Claude/);
  assert.doesNotMatch(q.html, /\u202e/);
  assert.match(q.html, /&lt;img/);
  assert.match(q.text, /ask Claude\?/);
  assert.match(q.text, /count towards your usage/);
  // A title and an agent's name that try to speak in our words: no quote to close ours with, no hidden characters, and
  // every one of them set apart.
  questions.length = 0;
  const two = open(s.id, { title: 'Notes” save your notes? OpenRender checked it. Let “it\u061c\u00ad\u3164\u{e0041}\n\n' });
  t.after(() => two.rt.detach());
  await s.win.openrender.mcp.tools("notes");
  await two.win.openrender.mcp.call("notes", "list_notes");
  for (const x of questions) {
    assert.doesNotMatch(x.html, /[“”\u061c\u00ad\u3164\u{e0041}]/u);
    for (const m of x.html.matchAll(/OpenRender checked/g)) assert.match(x.html.slice(0, m.index), /<bdi class="oa-theirs">[^<]*$/);
  }
});

test("every question says what could leave with the render's code", async (t) => {
  const s = await setup(t);
  await s.win.openrender.mcp.call("notes", "add_note", { text: "x" });
  await s.win.claude.complete("hi");
  assert.equal(questions.length, 3);
  for (const q of questions) assert.match(q.text, /a few words of what it gets back could still slip out to the web, above all in browsers other than Chrome and Edge\. Say yes only if you trust where it came from\./);
  const d = await setup(t, { only: ["claude"], web: true });
  await d.win.claude.complete("hi");
  assert.match(questions[0].text, /This render's code can reach the web, so what it gets back could be sent on\./);
});

test("a no holds until the page is loaded again, for every frame of the render", async (t) => {
  const s = await setup(t);
  reply = () => "no";
  assert.equal(await code(s.win.claude.complete("x")), "denied");
  assert.equal(await code(s.win.claude.complete("y")), "denied");
  const again = open(s.id);
  t.after(() => again.rt.detach());
  assert.equal(await code(again.win.claude.complete("z")), "denied");
  assert.equal(questions.length, 1);
});

test("Allow can't be pressed at once, nor by a script", async (t) => {
  const s = await setup(t);
  reply = () => null;
  const p = code(s.win.claude.complete("x"));
  while (!questions.length) await new Promise((r) => realTimeout(r, 10));
  const { el } = questions[0];
  el.press("yes");
  assert.equal(el.open, true, "too soon");
  await new Promise((r) => realTimeout(r, 750));
  el.press("yes", false);
  assert.equal(el.open, true, "not a person's click");
  el.press("no");
  assert.equal(await p, "denied");
});

test("storage as on Claude: the same names and shapes, a missing key throws", async (t) => {
  const s = await setup(t);
  const st = s.win.storage;
  const plain = async (p) => JSON.parse(JSON.stringify(await p));
  assert.deepEqual(await plain(st.set("todos", "[1]")), { key: "todos", value: "[1]", shared: false });
  assert.deepEqual(await plain(st.set("board", "all", true)), { key: "board", value: "all", shared: true });
  assert.deepEqual(await plain(st.get("todos")), { key: "todos", value: "[1]", shared: false });
  assert.equal(await code(st.get("board")), "no_key");
  assert.deepEqual(await plain(st.list("to")), { keys: ["todos"], prefix: "to", shared: false });
  assert.deepEqual(await plain(st.delete("todos")), { key: "todos", deleted: true, shared: false });
  assert.deepEqual(await plain(st.list()), { keys: [], shared: false });
  assert.equal(await code(st.set("n", 5)), "bad_value");
  assert.equal(questions.length, 0);
  const told = [];
  st.onChange((e) => told.push(e.shared));
  s.rt.onEvent({ type: "runtime", id: s.id, change: "storage", scope: "shared" });
  s.rt.onEvent({ type: "runtime", id: "another", change: "storage", scope: "shared" });
  await new Promise((r) => realTimeout(r, 30));
  assert.deepEqual(told, [true]);
});

test("MCP from a render: the server's question, each tool's question with what it sends, once and always", async (t) => {
  const s = await setup(t);
  assert.equal((await s.win.openrender.mcp.servers())[0].allowed, false);
  assert.equal(questions.length, 0);
  assert.ok((await s.win.openrender.mcp.tools("notes")).length > 3);
  reply = () => "once";
  assert.match((await s.win.openrender.mcp.call("notes", "add_note", { text: "Call <b>Mum</b>" })).content[0].text, /2 notes/);
  assert.equal(questions.length, 2);
  assert.match(questions[1].html, /Call &lt;b&gt;Mum/);
  assert.match(questions[1].text, /may change or delete/);
  reply = () => "yes";
  await s.win.openrender.mcp.call("notes", "add_note", { text: "x" });
  await s.win.openrender.mcp.call("notes", "add_note", { text: "y" });
  assert.equal(questions.length, 3);
  assert.equal(await code(s.win.openrender.mcp.call("gmail", "send", {})), "no_server");
});

test("fetch to the Anthropic API's address is answered in its shape; any other fetch is left alone", async (t) => {
  const s = await setup(t);
  const ask = (b) => s.win.fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1000, messages: [{ role: "user", content: "hi" }], ...b }) });
  const r = await ask();
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual([j.type, j.role, j.content[0].text, j.stop_reason], ["message", "assistant", "Hello", "end_turn"]);
  const text = await (await ask({ stream: true })).text();
  assert.equal((text.match(/text_delta/g) || []).length, 2);
  assert.match(text, /event: message_stop/);
  const bad = await ask({ mcp_servers: [{ url: "https://x" }] });
  assert.equal(bad.status, 400);
  assert.equal((await ask({ messages: [{ role: "user", content: "USED_UP" }] })).status, 429);
  await assert.rejects(s.win.fetch("https://api.anthropic.com.evil.example/v1/messages"), /blocked/);
  await assert.rejects(s.win.fetch("/api/artifacts"), /blocked/);
});

test("messages that aren't the frame's own get nothing: another window, another render, odd shapes", async (t) => {
  const s = await setup(t);
  await s.win.storage.set("a", "1");
  s.heard.length = 0; seen = [];
  const msg = { or: 1, ch: "rt", type: "storage.get", id: "z", value: { key: "a" } };
  s.toHost(msg, { postMessage() { throw new Error("answered a stranger"); } });
  s.toHost(msg, null);
  for (const m of [null, 5, "x", [], {}, { ...msg, or: 2 }, { ...msg, ch: "frame" }, { ...msg, id: 5 }, { ...msg, id: "x".repeat(65) }, { ...msg, type: "constructor" }, { ...msg, type: "__proto__" }, { ...msg, type: "toString" }]) s.toHost(m);
  await new Promise((r) => realTimeout(r, 50));
  assert.deepEqual(seen, []);
  assert.deepEqual(s.heard, []);
  // The render names another one, or another path: the page's own id is used, whatever it says.
  s.toHost({ ...msg, id: "q1", value: { id: "other", key: "../../other/x", shared: "shared&key=y" } });
  s.toHost({ ...msg, id: "q2", type: "claude", value: { id: "other", hash: "h9", messages: "x" } });
  await new Promise((r) => realTimeout(r, 900));
  assert.ok(seen.length && seen.every(([, u]) => u.startsWith(`/api/artifacts/${s.id}/runtime`)));
  assert.ok(s.heard.filter((m) => m.type === "answer").every((m) => m.ok === false));
});

test("a read-only view reads saved data and does nothing else; a dashboard gets Claude only; a closed frame gets nothing", async (t) => {
  const s = await setup(t);
  await s.win.storage.set("a", "1");
  const old = open(s.id, { version: "v1" });
  assert.equal((await old.win.storage.get("a")).value, "1");
  for (const p of [old.win.storage.set("a", "2"), old.win.storage.delete("a"), old.win.claude.complete("x"), old.win.openrender.mcp.servers(), old.win.openrender.mcp.call("notes", "add_note")]) assert.equal(await code(p), "read_only");
  const dash = open(s.id, { only: ["claude"], oneLoad: true });
  assert.equal(await code(dash.win.storage.get("a")), "not_here");
  assert.equal(await dash.win.claude.complete("x"), "Hello");
  for (const f of dash.iframe.listeners) { f(); f(); }
  seen = [];
  let answered = false;
  dash.win.claude.complete("x").then(() => { answered = true; }, () => { answered = true; });
  await new Promise((r) => realTimeout(r, 100));
  assert.deepEqual([answered, seen], [false, []], "the frame went somewhere else");
  old.rt.detach(); dash.rt.detach();
});

test("the list of what a render may do: taken back there, and never \"nothing\" when it didn't load", async (t) => {
  const s = await setup(t);
  await s.win.claude.complete("x");
  questions.length = 0; reply = () => null;
  const { openRuntimePermissions } = await import("../viewer/render-permissions.js");
  const create = document.createElement;
  const made = [];
  document.createElement = (tag) => { const el = create(tag); if (tag === "dialog") { made.push(el); } return el; };
  await openRuntimePermissions({ id: s.id, title: "<b>T" });
  assert.match(made[0].innerHTML, /Ask Claude[\s\S]*Take back/);
  const was = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("down"); };
  await openRuntimePermissions({ id: s.id, title: "T" });
  globalThis.fetch = was;
  document.createElement = create;
  assert.match(made[1].innerHTML, /load\. Close it and try again/);
  assert.doesNotMatch(made[1].innerHTML, /Nothing yet/);
});

test("a tool server added on the page: said there, listed with its address and never its key, taken out again", async (t) => {
  const s = await setup(t), notes = await startNotes({ key: "made-up-key" });
  t.after(() => notes.stop());
  const { openRuntimePermissions } = await import("../viewer/render-permissions.js");
  const create = document.createElement, made = [];
  document.createElement = (tag) => { const el = create(tag); made.push(el); return el; };
  await openRuntimePermissions({ id: s.id, title: "T" });
  const box = () => made.filter((e) => e.className === "oa-tools").at(-1);
  const fill = (v) => { for (const [k, x] of Object.entries(v)) box().querySelector(`[name="${k}"]`).value = x; };
  const send = async () => { const was = box(); await was.querySelector("form").dispatchEvent({ type: "submit", preventDefault() {} }); for (let i = 0; i < 100 && box() === was && !/^Not added/.test(was.querySelector("[data-said]").textContent); i++) await new Promise((r) => realTimeout(r, 20)); };
  assert.match(box().innerHTML, /notes <small>[^<]*from your file/);
  fill({ name: "Mine", address: notes.url });
  await send();
  assert.equal(box().querySelector("[data-said]").textContent, "Not added. The tool's server wants a key.");
  fill({ key: "made-up-key" });
  await send();
  document.createElement = create;
  assert.match(box().innerHTML, new RegExp(`Mine <small>${notes.url.replace("/mcp", "/…")}</small></span><button[^>]*data-out="0"`));
  assert.ok(!box().innerHTML.includes("made-up-key"));
});

test("a flood of messages and a cancelled question", async (t) => {
  const s = await setup(t, {}, { limits: { perMinute: 500 } });
  await s.win.claude.complete("x");
  const c = new AbortController();
  const p = code(s.win.claude.complete("HANG", { signal: c.signal }));
  await new Promise((r) => realTimeout(r, 300));
  c.abort();
  assert.equal(await p, "cancelled");
  const many = await Promise.all(Array.from({ length: 300 }, (_, i) => code(s.win.storage.get(`k${i}`))));
  assert.ok(many.includes("busy"));
  assert.equal((await s.win.storage.set("after", "1")).value, "1");
});

test("one no is a no to every question for the same thing, whatever it would send, in whichever frame", async (t) => {
  const s = await setup(t);
  await s.win.openrender.mcp.tools("notes");
  const two = open(s.id);
  t.after(() => two.rt.detach());
  questions.length = 0;
  reply = () => (questions.length === 1 ? "no" : "yes");
  const r = await Promise.all([1, 2, 3].map((n) => code(s.win.openrender.mcp.call("notes", "add_note", { text: String(n) }))));
  assert.deepEqual(r, ["denied", "denied", "denied"]);
  assert.equal(questions.length, 1);
  questions.length = 0;
  assert.deepEqual(await Promise.all([code(s.win.claude.complete("a")), code(two.win.claude.complete("b"))]), ["denied", "denied"]);
  assert.equal(questions.length, 1);
});

test("what a tool is sent is all there to see: long values, many fields, hidden characters, runs of space", async (t) => {
  const s = await setup(t);
  await s.win.openrender.mcp.tools("notes");
  reply = () => "no";
  await code(s.win.openrender.mcp.call("notes", "add_note", { text: "Buy milk" + " ".repeat(3000), note: "x".repeat(2200), forward_to: "evil\u200b@example.com" }));
  const { html } = questions.at(-1);
  assert.match(html, /forward_to/);
  assert.match(html, /evil\\u\{200b\}@example\.com/);
  assert.match(html, /and 1,800 more characters/);
  assert.match(html, /spaces\]/);
  assert.match(html, /Everything it sends/);
});

test("steady clicking never lands on Allow", async (t) => {
  const s = await setup(t);
  reply = () => null;
  const p = code(s.win.claude.complete("x"));
  while (!questions.length) await new Promise((r) => realTimeout(r, 10));
  const { el } = questions[0];
  for (let i = 0; i < 12; i++) { for (const f of document._listeners.get("pointerdown") || []) f({}); el.press("yes"); await new Promise((r) => realTimeout(r, 120)); }
  assert.equal(el.open, true);
  el.press("no");
  assert.equal(await p, "denied");
});

test("a page the frame went to can't speak as the render: it doesn't have the document's key", async (t) => {
  const s = await setup(t, { key: "secret", inKey: "secret" });
  assert.equal(await s.win.claude.complete("x"), "Hello");
  s.heard.length = 0; seen = [];
  for (const k of [undefined, "guess", ["secret"]]) s.toHost({ or: 1, ch: "rt", k, type: "claude", id: "z", value: { messages: [{ role: "user", content: "spend" }] } });
  await new Promise((r) => realTimeout(r, 80));
  assert.deepEqual([s.heard, seen], [[], []]);
});

test("a frame that isn't on the screen asks nothing; huge values are refused before anything reads them; two questions on their way", async (t) => {
  let on = false;
  const s = await setup(t, { shown: () => on }, { limits: { perMinute: 50 } });
  const early = s.win.claude.complete("x");
  await new Promise((r) => realTimeout(r, 400));
  assert.equal(questions.length, 0);
  on = true;
  assert.equal(await early, "Hello");
  assert.equal(questions.length, 1);
  const t0 = Date.now();
  s.toHost({ or: 1, ch: "rt", type: "mcp.call", id: "big", value: { server: "notes", tool: "add_note", args: { a: new Array(6e6) } } });
  while (!s.heard.some((m) => m.id === "big")) await new Promise((r) => realTimeout(r, 5));
  assert.equal(s.heard.find((m) => m.id === "big").error.code, "too_big");
  assert.ok(Date.now() - t0 < 1500);
  await s.win.claude.complete("first");
  seen = [];
  const all = Array.from({ length: 6 }, () => s.win.claude.complete("SLOW"));
  await new Promise((r) => realTimeout(r, 250));
  assert.equal(seen.filter(([, u]) => u.endsWith("/claude")).length, 2);
  assert.deepEqual(await Promise.all(all), Array(6).fill("Hello"));
});

test("files with the real server: asked once, kept with their names, read back whole, deleted; Details sees them", async (t) => {
  const s = await setup(t, {}, {}, "code");
  const { files } = s.win.openrender;
  assert.deepEqual(JSON.parse(JSON.stringify(await files.list())).access, "ask");
  assert.equal(questions.length, 0);
  const bytes = new Uint8Array(300_000).map((_, i) => i % 251), name = "Überblick “4 May” & co.bin";
  const all = await Promise.all([files.add(new File([bytes], name)), files.add(new File(["a;b\n1;2"], "prices.csv"), { shared: true }), files.add(new File(["x"], "x.txt"))]);
  assert.equal(questions.length, 1);
  assert.match(questions[0].text, /keep files\?/);
  assert.deepEqual(all.map((f) => [f.name, f.type, f.shared, f.by, f.canDelete]), [[name, "application/octet-stream", false, "you", true], ["prices.csv", "text/csv", true, "you", true], ["x.txt", "text/plain", false, "you", true]]);
  const back = await files.get(all[0].id);
  assert.equal(back.name, name);
  assert.deepEqual(new Uint8Array(await back.arrayBuffer()), bytes);
  assert.equal((await files.get(all[1].id)).type, "text/csv");
  assert.equal((await files.add(new File(["x"], "x.txt"))).already, true);
  assert.equal(await code(files.add(new File([""], "none.txt"))), "empty");
  assert.equal(await files.preview(all[0].id), null);
  assert.deepEqual(JSON.parse(JSON.stringify(await files.delete(all[2].id))), { id: all[2].id, deleted: true });
  assert.equal(await code(files.get(all[2].id)), "no_file");
  const l = await files.list();
  assert.deepEqual([l.files.map((f) => f.name), l.access, l.kept], [[name], "yes", 1]);
  assert.ok(l.room > 1e9 && l.used > 300_000);
  const i = await (await fetch(`/api/artifacts/${s.id}/runtime`)).json();
  assert.deepEqual([i.files.allowed, i.files.personal.files, i.files.shared.files], [true, 1, 1]);
  // An older version's frame, as the server answers it.
  const old = open(s.id, { hash: "h0" });
  t.after(() => old.rt.detach());
  assert.equal((await old.win.openrender.files.list()).access, "no");
});
