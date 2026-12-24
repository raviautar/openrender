// A talk's channel: the presenter's page and the same person's phone hear each other (lib/talk.mjs locally,
// Supabase Realtime's broadcast on the site, site/lib/supabase/host.mjs).
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { talkWord } from "../lib/talk.mjs";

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

test("a deck's talk: one name for the deck, the phone's word reaches the talk and not itself, and only a talk's words", async () => {
  const deck = (await api("POST", "/api/artifacts", { type: "slides", title: "Talk" })).body.id, other = (await api("POST", "/api/artifacts", { type: "slides", title: "Other" })).body.id;
  const a = (await api("GET", `/api/artifacts/${deck}/talk`)).body, b = (await api("GET", `/api/artifacts/${deck}/talk`)).body;
  assert.equal(a.via, "local");
  assert.equal(a.topic, b.topic, "the laptop and the phone get the same channel");
  assert.notEqual((await api("GET", `/api/artifacts/${other}/talk`)).body.topic, a.topic);
  const design = (await api("POST", "/api/artifacts", { type: "design", title: "D" })).body.id;
  assert.equal((await api("GET", `/api/artifacts/${design}/talk`)).status, 400);
  const laptop = listen(a.topic, "laptop1"), phone = listen(a.topic, "phone1");
  try {
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await api("POST", `/api/talk/${a.topic}?me=phone1`, { type: "go", slide: "s3", extra: "x".repeat(50) })).status, 200);
    await until(() => laptop.heard.length === 1);
    assert.deepEqual(laptop.heard, [{ type: "go", slide: "s3" }], "only what a talk says");
    assert.deepEqual(phone.heard, [], "not back to the one who said it");
    assert.equal((await api("POST", `/api/talk/${a.topic}?me=phone1`, { type: "run", code: "x" })).status, 400);
    assert.equal((await api("POST", `/api/talk/nope?me=phone1`, { type: "go" })).status, 400);
  } finally { laptop.stop(); phone.stop(); }
  assert.deepEqual(talkWord({ type: "at", slide: "a b", i: 2.4 }), { type: "at", i: 2 }, "a slide id of other letters is left out");
});

test("on the site: Supabase Realtime, on a channel for this person and deck only, and none without the project's address", async (t) => {
  const keep = { ...process.env };
  t.after(() => { for (const k of ["OPENRENDER_TALK_SECRET", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY"]) { if (keep[k] == null) delete process.env[k]; else process.env[k] = keep[k]; } });
  Object.assign(process.env, { OPENRENDER_TALK_SECRET: "made-up secret", NEXT_PUBLIC_SUPABASE_URL: "https://made-up.supabase.co", NEXT_PUBLIC_SUPABASE_ANON_KEY: "made-up-public-key" });
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host();
  const deck = (await ann.call("POST", "/api/artifacts", { type: "slides", title: "Hers" }, h)).body.id;
  const a1 = (await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body, a2 = (await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body;
  assert.deepEqual({ ...a1, topic: undefined }, { via: "realtime", url: "https://made-up.supabase.co", key: "made-up-public-key", topic: undefined });
  assert.equal(a1.topic, a2.topic);
  assert.notEqual((await bob.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body.topic, a1.topic, "another person can't name her channel");
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  assert.deepEqual((await ann.call("GET", `/api/artifacts/${deck}/talk`, null, h)).body, { via: "none" });
});
