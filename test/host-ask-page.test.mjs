// What he has selected and in view, asked of the open page by whichever instance of the site an agent's call lands on
// (site/lib/supabase/ask-page.mjs): over the render's Realtime channel, nothing kept, capped in time.

import test from "node:test";
import assert from "node:assert/strict";
import "./fixtures/no-supabase-js.mjs";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { askPage, hereOf } from "../site/lib/supabase/ask-page.mjs";
import { signFrom, askedHere, hereNow } from "../viewer/said.js";
import { tellWhere } from "../viewer/design-where.js";

const { createMcp } = await import("../site/lib/supabase/agent.mjs");
const text = async (mcp, ctx, name, args) => { const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, ctx)).json; assert.ok(!r.result?.isError, JSON.stringify(r)); return r.result.content.map((c) => c.text).join("\n"); };

// Realtime as far as these need it: a channel per topic, presence of the pages on it, broadcast to the others there.
// pages: topic -> [answer(where) -> what the page says, or null to stay quiet]
function fakeRealtime(pages, { presence = true } = {}) {
  const seen = { sockets: 0, asked: 0 };
  class WS {
    constructor(u) { seen.sockets++; seen.url = u; setTimeout(() => this.onopen?.(), 1); }
    send(s) {
      const d = JSON.parse(s), here = pages.get(d.topic.replace(/^realtime:/, "")) || [], back = (event, payload) => setTimeout(() => this.onmessage?.({ data: JSON.stringify({ topic: d.topic, event, payload }) }), 2);
      if (d.event === "phx_join") { back("phx_reply", { status: "ok", response: {} }); if (presence) back("presence_state", Object.fromEntries(here.map((_, i) => [`page${i}`, { metas: [{ page: 1 }] }]))); }
      if (d.event === "broadcast" && d.payload.payload.type === "where") { seen.asked++; for (const p of here) { const a = p(d.payload.payload); if (a) back("broadcast", { type: "broadcast", event: "talk", payload: { type: "here", q: d.payload.payload.q, ...a } }); } }
    }
    close() { this.closed = true; }
  }
  return { WS, seen };
}

test("no page open: nothing, at once; pages open: each one's answer, and the one he is at taken", async () => {
  const pages = new Map(), { WS, seen } = fakeRealtime(pages), o = { url: "http://rt.example", key: "anon", topic: "t1", WS };
  let t = Date.now();
  assert.deepEqual(await askPage(o), [], "nobody there");
  assert.ok(Date.now() - t < 200, "no wait without a page");
  assert.equal(seen.asked, 0, "nobody asked");
  pages.set("t1", [() => ({ selected: { items: ["A1:B2"], ago: 9000 } }), () => ({ selected: { items: ["C3"], ago: 1000 }, viewing: { slide: "s2", ago: 500 } })]);
  const answers = await askPage(o);
  assert.equal(answers.length, 2);
  assert.deepEqual(hereOf(answers), { selected: { items: ["C3"], ago: 1000 }, viewing: { slide: "s2", ago: 500 } });
  // A page that doesn't answer: nothing, at the cap.
  pages.set("t1", [() => null]);
  t = Date.now();
  assert.equal(await askPage({ ...o, ms: 300 }), null);
  assert.ok(Date.now() - t < 600);
  // No WebSocket, no address: nothing, no error.
  assert.equal(await askPage({ ...o, WS: undefined }), null);
  assert.equal(await askPage({ ...o, url: "" }), null);
  // Two deck windows: the one he did something in last.
  assert.equal(hereOf([{ viewing: { slide: "a", ago: 100 } }, { viewing: { slide: "b", ago: 5000, did: "Typed", didAgo: 6000 } }]).viewing.slide, "b");
});

test("on the site's several instances an agent sees the cells selected and the slide in view the page told another one", async (t) => {
  const keep = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "OPENRENDER_TALK_SECRET"].map((k) => [k, process.env[k]]), ws = globalThis.WebSocket;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://rt.example", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-made-up", SUPABASE_SERVICE_ROLE_KEY: "service-made-up" });
  delete process.env.OPENRENDER_TALK_SECRET;
  const pages = new Map(), { WS, seen } = fakeRealtime(pages);
  globalThis.WebSocket = WS;
  t.after(() => { globalThis.WebSocket = ws; for (const [k, v] of keep) v == null ? delete process.env[k] : (process.env[k] = v); });

  const w = hosted(t), ann = w.person("ann"), one = w.host(), two = w.newHost();
  const sheet = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Costs" })).body.id;
  // The page told instance one (a stale pick there); the agent's call comes to instance two.
  await ann.call("PUT", `/api/artifacts/${sheet}/selected`, { items: ["A1"] }, one);
  const topic = (await ann.call("GET", `/api/artifacts/${sheet}/signs`, null, two)).body.topic;
  pages.set(topic, [() => ({ selected: { items: ["B2:B3"], ago: 3000 } })]);
  const mcp = createMcp({ host: two, repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "d".repeat(16) } };
  const out = await text(mcp, ctx, "get_sheet", { id: sheet });
  assert.match(out, /Selected: B2:B3: picked in the open page 3 s ago/);

  // A deck: the slide in view on the page, wherever it said so.
  const deck = (await ann.call("POST", "/api/artifacts", { type: "slides", title: "Pitch" })).body.id;
  await text(mcp, ctx, "add_slide", { id: deck, html: "<h1>One</h1>" });
  await text(mcp, ctx, "add_slide", { id: deck, html: "<h1>Two</h1>" });
  const slides = (await ann.call("GET", `/api/artifacts/${deck}/deck`, null, two)).body.deck.slides;
  pages.set((await ann.call("GET", `/api/artifacts/${deck}/signs`, null, two)).body.topic, [() => ({ viewing: { slide: slides.at(-1).id, ago: 2000, did: "Typed", didAgo: 2000 } })]);
  const v = (await ann.call("GET", `/api/artifacts/${deck}/viewing`, null, two)).body;
  assert.equal(v.slide, slides.at(-1).id);
  assert.equal(v.n, slides.length);
  assert.equal(v.did.label, "Typed");

  // A design: the page and the boards in view, as its own page answers (viewer/design-where.js, said.js); of two windows
  // the one he moved in last, not the one that only said it is still open.
  const design = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Shop" })).body.id;
  await ann.call("POST", `/api/artifacts/${design}/canvas/ops`, { ops: ["Home", "Order"].map((n, i) => ({ op: "board.add", file: `${n}.dc.html`, entry: { x: i * 500, y: 0, w: 390, h: 844, title: n }, html: `<!doctype html><h1>${n}</h1>` })) }, one);
  const page = (await ann.call("GET", `/api/artifacts/${design}/canvas`, null, two)).body.canvas.pages[0].id, told = [];
  const w2 = tellWhere({ id: design, now: () => ({ page, boards: ["Order.dc.html"], shown: 1 }), send: (b) => told.push(b), doc: null, win: null, hold: 0 });
  w2.say(); await new Promise((r) => setTimeout(r, 20)); w2.stop();
  assert.deepEqual(told, [{ page, boards: ["Order.dc.html"], shown: 1 }]);
  const answer = hereNow(Date.now() + 5000).viewing;
  assert.deepEqual([answer.page, answer.boards, answer.shown], [page, ["Order.dc.html"], 1]);
  assert.ok(answer.ago >= 5000 && answer.movedAgo === answer.ago, JSON.stringify(answer));
  pages.set((await ann.call("GET", `/api/artifacts/${design}/signs`, null, two)).body.topic, [() => ({ viewing: { page, boards: ["Home.dc.html"], shown: 1, ago: 10, movedAgo: 90000 } }), () => ({ viewing: answer })]);
  assert.match(await text(mcp, ctx, "get_canvas", { id: design }), /The user has page .{0,40}board .{0,12}Order.{0,80} in view now/);

  // The page closed (its last word may have gone to the other instance): nothing selected any more, and nobody asked.
  pages.delete(topic);
  const asked = seen.asked;
  await new Promise((r) => setTimeout(r, 1600));
  assert.doesNotMatch(await text(mcp, ctx, "get_sheet", { id: sheet }), /Selected:/);
  assert.equal(seen.asked, asked);
  // Without Realtime (no address): what this instance was told, as before.
  await ann.call("PUT", `/api/artifacts/${sheet}/selected`, { items: ["C4"] }, two);
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  await new Promise((r) => setTimeout(r, 1600));
  assert.match(await text(mcp, ctx, "get_sheet", { id: sheet }), /Selected: C4/);
});

test("the page takes only the signs the site sends, rebuilt, and answers only its questions", () => {
  assert.deepEqual(signFrom({ type: "agent", id: "a1", state: "reading", where: "slide 2", agent: { name: "Claude", kind: "agent" }, extra: 1 }, "a1"), { type: "agent", id: "a1", state: "reading", where: "slide 2", agent: { name: "Claude", kind: "agent" } });
  assert.equal(signFrom({ type: "agent", id: "a1", state: "wrote", change: { id: "c1", summary: "made up" } }, "a1"), null, "a change card isn't taken from the channel");
  assert.equal(signFrom({ type: "agent", id: "b2", state: "reading" }, "a1"), null, "another render's");
  assert.equal(signFrom({ type: "agent", id: "a1", state: "did", agent: { name: "x".repeat(500) } }, "a1").agent.name.length, 60);
  assert.equal(askedHere({ type: "where", q: "ab12cd34" }), true);
  assert.equal(askedHere({ type: "where", q: "<img src=x>" }), false);
});

test("a made-up render id, or many, opens no socket: only a render this instance has loaded for its person is asked", async (t) => {
  const keep = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"].map((k) => [k, process.env[k]]), ws = globalThis.WebSocket;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://rt.example", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-made-up", SUPABASE_SERVICE_ROLE_KEY: "service-made-up" });
  const { WS, seen } = fakeRealtime(new Map());
  globalThis.WebSocket = WS;
  t.after(() => { globalThis.WebSocket = ws; for (const [k, v] of keep) v == null ? delete process.env[k] : (process.env[k] = v); });
  const w = hosted(t), ann = w.person("ann");
  for (let k = 0; k < 50; k++) await ann.call("GET", `/api/artifacts/madeup${k}/selected`);
  assert.equal(seen.sockets, 0);
  // the daily name: the signs answer says when to ask again
  const sheet = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Costs" })).body.id;
  const n = (await ann.call("GET", `/api/artifacts/${sheet}/signs`)).body;
  assert.ok(n.ttl > 0 && n.ttl <= 86400000, JSON.stringify(n));
});

test("asking the open page, and what a page says itself, brings no old version and no picture of the render down", async (t) => {
  const keep = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"].map((k) => [k, process.env[k]]), ws = globalThis.WebSocket;
  Object.assign(process.env, { NEXT_PUBLIC_SUPABASE_URL: "http://rt.example", NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-made-up", SUPABASE_SERVICE_ROLE_KEY: "service-made-up" });
  const pages = new Map(), { WS, seen } = fakeRealtime(pages);
  globalThis.WebSocket = WS;
  t.after(() => { globalThis.WebSocket = ws; for (const [k, v] of keep) v == null ? delete process.env[k] : (process.env[k] = v); });
  const w = hosted(t), ann = w.person("ann"), id = await ann.doc("Plan", "Their first line.\n"), big = "A line that makes this old version a big one, so that it is kept in the bucket.\n".repeat(4000);
  for (let i = 0; i < 9; i++) {
    assert.equal((await ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: `${i}\n${big}` })).status, 200);
    const [now] = (await ann.call("GET", `/api/artifacts/${id}/doc/versions`)).body;
    assert.equal((await ann.call("PATCH", `/api/artifacts/${id}/doc/versions/${now.id}`, { name: `Draft ${i}` })).status, 200);
  }
  await ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Their last line.\n" });
  const topic = (await ann.call("GET", `/api/artifacts/${id}/signs`)).body.topic, asked = [];
  assert.ok(Object.keys(w.row(id).content.blobs || {}).filter((f) => f.startsWith("doc/.history/")).length >= 5, "old versions are in the bucket");
  w.db.H.wait = async (i) => { if (i.op === "download") asked.push(i.p); };
  const read = async () => text(createMcp({ host: w.newHost(), repoRoot: ROOT, siteUrl: "https://site.example" }), { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } }, "get_doc", { id });
  assert.doesNotMatch(await read(), /Selected:/);
  assert.equal(seen.sockets, 1, "asked whether a page is open");
  assert.deepEqual(asked, [], "nobody there: none came down");
  pages.set(topic, [() => ({ selected: { items: ["the words “last line”"], ago: 500 } })]);
  assert.match(await read(), /Selected: .*last line/);
  assert.deepEqual(asked, [], "a page that answers: none came down");
  // the page tells an instance that hasn't had the render yet
  assert.equal((await ann.call("PUT", `/api/artifacts/${id}/selected`, { items: ["the words “first”"] }, w.newHost())).status, 200);
  assert.deepEqual(asked, [], "said by the page: none came down");
});
