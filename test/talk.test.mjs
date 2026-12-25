// A talk's channel: the presenter's page and the same person's phone hear each other (lib/talk.mjs locally,
// Supabase Realtime's broadcast on the site, site/lib/supabase/host.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { talkWord, talkNames, DAY } from "../lib/talk.mjs";

let S;
before(async () => { S = await startServer({ env: {} }); });
after(() => S.stop());
const api = async (m, p, b) => { const r = await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };

// The words one page on a channel hears, as they come.
function listen(topic, me) {
  const heard = [];
  const req = http.get(`${S.url}/api/talk/${topic}/events?me=${me}`, (res) => {
    let buf = "";
    res.on("data", (d) => { buf += d; let k; while ((k = buf.indexOf("\n\n")) >= 0) { const l = buf.slice(0, k).split("\n").find((x) => x.startsWith("data: ")); buf = buf.slice(k + 2); if (l) heard.push(JSON.parse(l.slice(6))); } });
  });
  return { heard, stop: () => req.destroy() };
}
const until = async (ok) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(ok()); };

test("a deck's talk: the lobby's name for the deck, each talk its own; the phone's word reaches the talk and not itself, and only a talk's words", async () => {
  const deck = (await api("POST", "/api/artifacts", { type: "slides", title: "Talk" })).body.id, other = (await api("POST", "/api/artifacts", { type: "slides", title: "Other" })).body.id;
  const a = (await api("GET", `/api/artifacts/${deck}/talk`)).body, b = (await api("GET", `/api/artifacts/${deck}/talk`)).body;
  assert.equal(a.via, "local");
  assert.equal(a.topic, b.topic, "the laptop and the phone meet in the same lobby");
  assert.ok(a.ttl > 0 && a.ttl <= DAY && a.talk === undefined);
  assert.notEqual((await api("GET", `/api/artifacts/${other}/talk`)).body.topic, a.topic);
  const design = (await api("POST", "/api/artifacts", { type: "design", title: "D" })).body.id;
  assert.equal((await api("GET", `/api/artifacts/${design}/talk`)).status, 400);
  const t = (await api("GET", `/api/artifacts/${deck}/talk?start=1`)).body.talk, p = (await api("GET", `/api/artifacts/${deck}/talk?ticket=${t.ticket}`)).body.talk;
  assert.equal(p.topic, t.topic, "the phone gets the talk's name for its ticket");
  assert.notEqual(t.topic, a.topic);
  const laptop = listen(t.topic, "laptop1"), phone = listen(t.topic, "phone1");
  try {
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await api("POST", `/api/talk/${t.topic}?me=phone1`, { type: "go", slide: "s3", extra: "x".repeat(50) })).status, 200);
    await until(() => laptop.heard.length === 1);
    assert.deepEqual(laptop.heard, [{ type: "go", slide: "s3" }], "only what a talk says");
    assert.deepEqual(phone.heard, [], "not back to the one who said it");
    assert.equal((await api("POST", `/api/talk/${t.topic}?me=phone1`, { type: "run", code: "x" })).status, 400);
    assert.equal((await api("POST", `/api/talk/nope?me=phone1`, { type: "go" })).status, 400);
    assert.equal((await api("POST", `/api/talk/${"N".repeat(32)}?me=phone1`, { type: "go" })).status, 410, "a name the server never gave");
    // The lobby carries a talk's ticket.
    assert.equal((await api("POST", `/api/talk/${a.topic}?me=laptop1`, { type: "talk", ticket: t.ticket })).status, 200);
  } finally { laptop.stop(); phone.stop(); }
  assert.deepEqual(talkWord({ type: "at", slide: "a b", i: 2.4 }), { type: "at", i: 2 }, "a slide id of other letters is left out");
  assert.equal(talkWord({ type: "talk", ticket: "not one" }), null);
});

test("a talk's name ends with the talk: whoever kept it hears nothing more, it takes no words, its ticket gives it no more, the next talk has another", async () => {
  const deck = (await api("POST", "/api/artifacts", { type: "slides", title: "Talk" })).body.id;
  const t = (await api("GET", `/api/artifacts/${deck}/talk?start=1`)).body.talk;
  const kept = listen(t.topic, "someone");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await api("POST", `/api/talk/${t.topic}?me=laptop1`, { type: "end" })).status, 200);
  await until(() => kept.heard.some((w) => w.type === "end"));
  kept.stop();
  assert.equal((await api("POST", `/api/talk/${t.topic}?me=someone`, { type: "end" })).status, 410, "no false end afterwards");
  assert.equal((await api("POST", `/api/talk/${t.topic}?me=someone`, { type: "go", slide: "s1" })).status, 410);
  const again = await new Promise((ok) => http.get(`${S.url}/api/talk/${t.topic}/events?me=someone`, (res) => { res.resume(); ok(res.statusCode); }));
  assert.equal(again, 410, "nor anything to listen to");
  assert.equal((await api("GET", `/api/artifacts/${deck}/talk?ticket=${t.ticket}`)).status, 410);
  const next = (await api("GET", `/api/artifacts/${deck}/talk?start=1`)).body.talk;
  assert.notEqual(next.topic, t.topic);
  assert.notEqual(next.ticket, t.ticket);
});

test("no name lasts more than a day: the lobby's turns over each day, a ticket older than a day gives nothing", () => {
  const now = Date.UTC(2026, 11, 24, 20, 0);
  const at = (ms, o) => talkNames("made-up secret", "ann\0deck", { ...o, now: ms });
  assert.equal(at(now).topic, at(now + 3600000).topic);
  assert.notEqual(at(now).topic, at(now + DAY).topic, "the next day, another lobby");
  assert.equal(at(now).ttl, 4 * 3600000, "until midnight");
  const { ticket, topic } = at(now, { start: true }).talk;
  assert.equal(at(now + DAY - 1000, { ticket }).talk.topic, topic, "the talk's name for its ticket, all its day");
  assert.equal(at(now + DAY + 1000, { ticket }), null, "and not after");
  assert.equal(at(now, { ticket: "zzzzzzzz.aaaaaaaaaaaa" }), null, "nor one from the future");
  assert.equal(at(now, { ticket: "garbage" }), null);
  assert.notEqual(talkNames("made-up secret", "bob\0deck", { ticket, now }).talk.topic, topic, "another person's name for the same ticket is another");
});

test("on the site: Supabase Realtime, on a channel for this person and deck only, and none without the project's address", async (t) => {
  const keep = { ...process.env };
  t.after(() => { for (const k of ["OPENRENDER_TALK_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) { if (keep[k] == null) delete process.env[k]; else process.env[k] = keep[k]; } });
  Object.assign(process.env, { OPENRENDER_TALK_SECRET: "made-up secret", NEXT_PUBLIC_SUPABASE_URL: "https://made-up.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "made-up-public-key" });
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host();
  const deck = (await ann.call("POST", "/api/artifacts", { type: "slides", title: "Hers" }, h)).body.id;
  const a1 = (await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body, a2 = (await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body;
  assert.deepEqual({ ...a1, topic: undefined, ttl: undefined }, { via: "realtime", url: "https://made-up.supabase.co", key: "made-up-public-key", topic: undefined, ttl: undefined });
  assert.equal(a1.topic, a2.topic);
  assert.ok(a1.ttl > 0 && a1.ttl <= DAY, "the lobby's name is for today");
  assert.notEqual((await bob.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body.topic, a1.topic, "another person can't name her channel");
  // A talk: its own name, which her phone gets for the ticket and another person doesn't.
  const tk = (await ann.call("GET", `/api/artifacts/${deck}/talk?start=1`, null, h)).body.talk;
  assert.ok(tk.ticket && tk.topic && tk.topic !== a1.topic);
  assert.equal((await ann.call("GET", `/api/artifacts/${deck}/talk?ticket=${tk.ticket}`, null, h)).body.talk.topic, tk.topic);
  assert.notEqual((await bob.call("GET", `/api/artifacts/${deck}/talk?ticket=${tk.ticket}`, null, h)).body.talk?.topic, tk.topic, "the ticket alone doesn't give it");
  const old = `${(Date.now() - DAY - 60000).toString(36)}.${"a".repeat(12)}`;
  assert.equal((await ann.call("GET", `/api/artifacts/${deck}/talk?ticket=${old}`, null, h)).status, 410, "a ticket from more than a day ago");
  assert.notEqual((await ann.call("GET", `/api/artifacts/${deck}/talk?start=1`, null, h)).body.talk.topic, tk.topic, "the next talk has another name");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.deepEqual((await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body, { via: "none" });
});

// A deck's page hears its own name and that of the design system it is on, on one socket (viewer/artifact.js hearSystem):
// an agent's change of the system is looked for at once. After the socket was cut both are heard again.
test("on the site a page hears a second name on the same socket, again after the socket was cut, and no more once it leaves it", async () => {
  const sockets = [], keep = globalThis.WebSocket, tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
  globalThis.WebSocket = class {
    constructor() { this.readyState = 0; this.names = new Set(); sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen?.(); }, 0); }
    send(raw) {
      const m = JSON.parse(raw);
      if (m.event === "phx_leave") this.names.delete(m.topic);
      if (m.event === "phx_join") { this.names.add(m.topic); setTimeout(() => this.onmessage?.({ data: JSON.stringify({ topic: m.topic, event: "phx_reply", payload: { status: "ok" } }) }), 0); }
    }
    close() { this.readyState = 3; }
  };
  const say = (name, payload) => { for (const s of sockets) if (s.readyState === 1 && s.names.has(`realtime:${name}`)) s.onmessage({ data: JSON.stringify({ topic: `realtime:${name}`, event: "broadcast", payload: { type: "broadcast", event: "agent", payload } }) }); };
  const { realtimeLink } = await import("../viewer/talk.js"), link = realtimeLink({ url: "https://made-up.supabase.co", key: "k", topic: "deck" });
  try {
    const own = [], system = [];
    link.on((w) => own.push(w.n));
    const stop = link.also("system", (w) => system.push(w.n));      // asked for before the socket is up
    await tick();
    say("deck", { n: 1 }); say("system", { n: 2 }); say("somebody", { n: 3 });
    assert.deepEqual([own, system, sockets.length], [[1], [2], 1]);
    sockets[0].readyState = 3; sockets[0].onclose();
    await tick(1100);
    say("deck", { n: 4 }); say("system", { n: 5 });
    assert.deepEqual([own, system, sockets.length], [[1, 4], [2, 5], 2]);
    stop();
    say("system", { n: 6 }); say("deck", { n: 7 });
    assert.deepEqual([own, system], [[1, 4, 7], [2, 5]]);
  } finally { link.close(); globalThis.WebSocket = keep; }
});
