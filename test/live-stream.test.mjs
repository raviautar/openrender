// The live stream of a page when the Mac slept, the network changed or a proxy answered for a server that was starting
// again: a stream that is dead but looks open is made anew, and the page reads what it missed (viewer/ui.js onEvents).
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createHub } from "../lib/events.mjs";

const on = {}, doc = { visibilityState: "visible", on: {} };
const listen = (map) => (type, fn) => (map[type] ||= []).push(fn);
const fire = (map, type, e = {}) => { for (const fn of map[type] || []) fn(e); };
const made = [];
class Stream {
  constructor(url) { made.push(this); this.url = url; this.readyState = 0; this.l = {}; }
  addEventListener(t, fn) { (this.l[t] ||= []).push(fn); }
  close() { this.readyState = 2; this.closed = true; }
  say(t, data = "1") { this.readyState = 1; if (t === "message") this.onmessage({ data }); else for (const fn of this.l[t] || []) fn({ data }); }
  fail(state) { this.readyState = state; this.onerror(); }
}
Object.assign(globalThis, { EventSource: Stream, addEventListener: listen(on) });
globalThis.document = { get visibilityState() { return doc.visibilityState; }, addEventListener: listen(doc.on), querySelector: () => null, querySelectorAll: () => [], documentElement: { dataset: {}, style: { setProperty() {} } } };
const { onEvents } = await import("../viewer/ui.js");

function page(t) {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e12 });
  made.length = 0;
  for (const m of [on, doc.on]) for (const k in m) delete m[k];
  doc.visibilityState = "visible";
  const got = { events: [], read: 0, there: [] };
  const stop = onEvents((e) => got.events.push(e), () => got.read++, (x) => got.there.push(x));
  t.after(() => { stop(); mock.timers.reset(); });
  made[0].say("hello");
  return got;
}
const pass = (s) => { for (let i = 0; i < s; i++) mock.timers.tick(1000); };

test("a quiet stream that still says ping is left alone; one that stopped saying it is made anew, and the page reads again", (t) => {
  const got = page(t);
  for (let i = 0; i < 20; i++) { pass(25); made[0].say("ping"); }
  assert.deepEqual([made.length, got.read], [1, 0]);
  pass(90);       // the network went: no error, no close, nothing
  assert.equal(made.length, 2);
  assert.ok(made[0].closed);
  made[1].say("hello");
  assert.equal(got.read, 1);
  made[1].say("message", "{\"type\":\"changed\"}");
  assert.equal(got.events.length, 1);
});

test("one that never answers is asked for again, one whose server has no ping is left alone once it said hello", (t) => {
  const got = page(t);
  pass(600);
  assert.equal(made.length, 1);
  fire(on, "online");
  assert.equal(made.length, 2);
  pass(90);       // connecting into nowhere
  assert.equal(made.length, 3);
  made[2].say("hello");
  assert.equal(got.read, 1);
});

for (const [how, jump] of [["forward", 6 * 3600000], ["back", -3600000]]) test(`the clock jumps by hours ${how} (the Mac slept): the first look after it makes the stream anew at once`, (t) => {
  const got = page(t), clock = Date.now;
  pass(25); made[0].say("ping");
  Date.now = () => clock() + jump;
  try { pass(10); } finally { Date.now = clock; }
  assert.equal(made.length, 2);
  made[1].say("hello");
  assert.equal(got.read, 1);
});

test("a tab hidden for a moment as the Mac went to sleep hears again when it is shown", (t) => {
  const got = page(t);
  doc.visibilityState = "hidden"; fire(doc.on, "visibilitychange");
  mock.timers.setTime(Date.now() + 3600000);       // its timers slept too
  doc.visibilityState = "visible"; fire(doc.on, "visibilitychange");
  assert.ok(made.length > 1);
  made.at(-1).say("hello");
  assert.equal(got.read, 1);
});

test("a proxy's error while the server starts again: the browser gives up on the stream, the page doesn't", (t) => {
  const got = page(t);
  made[0].fail(0);       // the browser's own try
  made[0].fail(2);       // answered 502: it won't try again
  assert.deepEqual(got.there, [true, false, false]);
  pass(4);
  assert.equal(made.length, 2);
  made[1].fail(2);
  pass(4);
  made[2].say("hello");
  assert.deepEqual([made.length, got.read, got.there.at(-1)], [3, 1, true]);
});

test("the server says ping where a page hears it, and lets go of a page that takes nothing in", async (t) => {
  const hub = createHub({ pingMs: 20 }), server = http.createServer((req, res) => hub.connect(req, res));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { hub.close(); server.closeAllConnections(); server.close(); });
  const ask = () => new Promise((r) => http.get({ port: server.address().port, agent: false }, r));
  const awake = await ask(), asleep = await ask();
  asleep.pause();
  let said = "";
  awake.on("data", (d) => { said = (said + d).slice(-200); });
  asleep.on("error", () => {});
  for (let i = 0; i < 200 && !said.includes("event: ping\ndata: 1\n\n"); i++) await new Promise((r) => setTimeout(r, 10));
  assert.match(said, /event: ping\ndata: 1\n\n/);
  assert.equal(hub.size, 2);
  for (let i = 0; i < 400 && hub.size > 1; i++) { hub.emit({ type: "changed", pad: "x".repeat(100000) }); await new Promise((r) => setTimeout(r, 2)); }
  assert.equal(hub.size, 1);
});

test("a page opened in a tab that isn't shown asks for nothing until it is, then listens and reads what it missed", (t) => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e12 });
  made.length = 0;
  for (const m of [on, doc.on]) for (const k in m) delete m[k];
  doc.visibilityState = "hidden";
  const got = { read: 0 };
  const stop = onEvents(() => {}, () => got.read++);
  t.after(() => { stop(); mock.timers.reset(); doc.visibilityState = "visible"; });
  pass(600);
  assert.equal(made.length, 0, "no stream while nobody looks");
  doc.visibilityState = "visible";
  fire(doc.on, "visibilitychange");
  assert.equal(made.length, 1);
  made[0].say("hello");
  assert.equal(got.read, 1, "and reads again: something may have changed meanwhile");
  doc.visibilityState = "hidden";
  fire(doc.on, "visibilitychange");
  pass(11);
  assert.ok(made[0].closed, "hidden again, it lets go after a while, as before");
});

test("the hosted site: a visit that goes into a dead connection (another network, no error said) is made anew soon after it was due; one that isn't due yet is waited for", (t) => {
  const got = page(t);
  for (const next of [5000, 30000]) {
    const n = made.length, s = made.at(-1);
    s.say("hello", JSON.stringify({ rev: 4, others: {}, next })); s.fail(0);      // the browser asks again by itself after next, and hears nothing
    pass(next / 1000 + 10); assert.equal(made.length, n);
    pass(15); assert.equal(made.length, n + 1); assert.ok(s.closed);
    made.at(-1).say("hello", JSON.stringify({ rev: 5, others: {}, next }));
  }
  assert.ok(got.read >= 2, "and what was missed is read");
});

// The hosted site has no stream: each hello closes, and says what there is to read and how soon to come again.
test("the hosted site's visits: the page says which render it shows, hands on what the hello says, and an agent's sign or the window's focus asks at once, once a second at most", (t) => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e12 });
  made.length = 0;
  for (const m of [on, doc.on]) for (const k in m) delete m[k];
  doc.visibilityState = "visible";
  const got = [];
  const stop = onEvents(() => {}, (says) => got.push(says), () => {}, { of: "a b" });
  t.after(() => { stop(); mock.timers.reset(); });
  assert.equal(made[0].url, "/api/events?of=a%20b");
  made[0].say("hello", JSON.stringify({ rev: 4, others: {} }));
  made[0].fail(0);                 // the answer ended: the browser asks again by itself, on the same one
  made[0].say("hello", JSON.stringify({ rev: 5, others: {} }));
  assert.deepEqual(got, [{ rev: 5, others: {} }]);
  made[0].fail(0);
  for (let i = 0; i < 5; i++) stop.now();
  assert.equal(made.length, 1);
  pass(1);
  assert.equal(made.length, 2);
  assert.ok(made[0].closed);
  made[1].say("hello", JSON.stringify({ rev: 6, others: {} }));
  assert.equal(got.at(-1).rev, 6);
  pass(20);
  fire(on, "focus");
  pass(1);
  assert.equal(made.length, 3);
});

test("a laptop's stream is left as it is by both, and a hello that says nothing reads everything", (t) => {
  mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"], now: 1e12 });
  made.length = 0;
  for (const m of [on, doc.on]) for (const k in m) delete m[k];
  doc.visibilityState = "visible";
  const got = [];
  const stop = onEvents(() => {}, (says) => got.push(says));
  t.after(() => { stop(); mock.timers.reset(); });
  assert.equal(made[0].url, "/api/events");
  made[0].say("hello", "{}");
  stop.now();
  fire(on, "focus");
  pass(5);
  assert.equal(made.length, 1);
  made[0].fail(0);
  made[0].say("hello");
  assert.deepEqual(got, [{}]);
});
