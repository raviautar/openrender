// What agents made lately (GET /api/made, lib/made.mjs), for the open pages that say "Claude is making ..." and open it
// in a tab (viewer/tabs.js): only what an agent session made, with the agent's name, after the time the page gives; on
// the hosted site from the person's own rows, never anyone else's. The database there is test/fake-supabase.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { agentNameOf } from "../lib/http.mjs";

const tick = (ms) => new Promise((r) => setTimeout(r, ms));

test("local: what an agent made since the page asked, with its name; a person's, an older one and the trash never", async (t) => {
  const s = await startServer({ watch: false });
  t.after(() => s.stop());
  const call = async (method, p, body, headers = {}) => {
    const r = await fetch(s.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    return r.json();
  };
  const agent = { "x-openrender-session": "sjob1234", "x-openrender-agent": encodeURIComponent("Claude Code") };
  const old = await call("POST", "/api/artifacts", { type: "doc", title: "Made before" }, agent);
  assert.equal(old.agent, "Claude Code");
  await tick(5100);       // past the few seconds read again
  const first = await call("GET", "/api/made");
  assert.deepEqual(first.made, [], "without a time: nothing, only the server's now");
  const poster = await call("POST", "/api/artifacts", { type: "design", title: "Street party poster" }, agent);
  await call("POST", "/api/artifacts", { type: "doc", title: "Mine" });
  const sheet = await call("POST", "/api/artifacts", { type: "sheet", title: "Sign-up" }, { ...agent, "x-openrender-agent": "Codex%20CLI" });
  const gone = await call("POST", "/api/artifacts", { type: "doc", title: "Gone" }, agent);
  await call("DELETE", `/api/artifacts/${gone.id}`);
  const r = await call("GET", `/api/made?since=${encodeURIComponent(first.now)}`);
  assert.deepEqual(r.made.map((a) => [a.title, a.type, a.agent]), [["Street party poster", "design", "Claude Code"], ["Sign-up", "sheet", "Codex CLI"]]);
  assert.equal(r.made[0].url, `/a/${poster.id}`);
  assert.equal(r.made[0].session, r.made[1].session, "one agent session: one job");
  assert.equal(sheet.agent, "Codex CLI");
  assert.ok(Date.parse(r.now) >= Date.parse(first.now));
  assert.equal((await call("GET", `/api/artifacts/${poster.id}`)).agent, "Claude Code", "the page reads who is making it");
  assert.equal((await call("GET", `/api/artifacts/${old.id}`)).agent, "Claude Code");
});

test("an agent's name as its requests give it: plain words, none for nothing", () => {
  assert.equal(agentNameOf("Claude%20Code"), "Claude Code");
  assert.equal(agentNameOf("  Grok   Build "), "Grok Build");
  assert.equal(agentNameOf("%E0%A4%A"), "%E0%A4%A", "not decodable: as it came");
  assert.equal(agentNameOf("<b>x</b>"), "bx/b");
  assert.equal(agentNameOf(""), null);
  assert.equal(agentNameOf(undefined), null);
  assert.equal(agentNameOf("a".repeat(400)), null);
  assert.equal(agentNameOf("a".repeat(100)).length, 60);
});

test("hosted: what the person's agents made since then, from their own rows, with the agent's name", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host();
  const as = (who, method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, who.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const talk = { "x-openrender-session": "token-ann", "x-openrender-made-in": "mtalk1", "x-openrender-agent": "Claude" };
  const first = (await as(ann, "GET", "/api/made")).body;
  assert.deepEqual(first.made, []);
  const doc = (await as(ann, "POST", "/api/artifacts", { type: "doc", title: "Ride plan" }, talk)).body;
  const deck = await as(ann, "POST", `/api/artifacts/${doc.id}/duplicate`, {}, talk);
  assert.equal(deck.status, 201, JSON.stringify(deck.body));
  await as(ann, "POST", "/api/artifacts", { type: "doc", title: "Typed by Ann" });
  await as(bob, "POST", "/api/artifacts", { type: "doc", title: "Bob's" }, { ...talk, "x-openrender-session": "token-bob" });
  const r = (await as(ann, "GET", `/api/made?since=${encodeURIComponent(first.now)}`)).body;
  assert.deepEqual(r.made.map((a) => [a.title, a.agent]), [["Ride plan", "Claude"], [deck.body.title, "Claude"]]);
  assert.equal(r.made[0].session, r.made[1].session);
  assert.equal((await as(ann, "GET", `/api/artifacts/${doc.id}`)).body.agent, "Claude");
  assert.deepEqual((await as(bob, "GET", `/api/made?since=${encodeURIComponent(first.now)}`)).body.made.map((a) => a.title), ["Bob's"]);
  // asked again from that answer: nothing said twice; a page opened after them hears nothing of them
  assert.deepEqual((await as(ann, "GET", `/api/made?since=${encodeURIComponent(r.now)}`)).body.made, []);
  const later = (await as(ann, "GET", "/api/made")).body;
  assert.deepEqual((await as(ann, "GET", `/api/made?since=${encodeURIComponent(later.now)}`)).body.made, []);
  assert.equal((await as(ann, "POST", "/api/made", {})).status, 405);
  // what it says it will show stands on its page until something is there; what a person's page sends as that is nobody's
  const kit = (await as(ann, "POST", "/api/artifacts", { type: "design-system", title: "Kwiek", about: " Blue boxes,\n red parcels. " }, talk)).body;
  assert.equal((await as(ann, "GET", `/api/artifacts/${kit.id}`)).body.about, "Blue boxes, red parcels.");
  assert.equal((await as(ann, "POST", "/api/artifacts", { type: "doc", title: "Hers", about: "x" })).body.about, undefined);
});

test("hosted: Your renders' card says which job made it and when an agent's change is its last write", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host();
  const as = (method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, ann.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const talk = { "x-openrender-session": "token-ann", "x-openrender-made-in": "mjob1", "x-openrender-agent": "Claude" };
  const doc = (await as("POST", "/api/artifacts", { type: "doc", title: "Shop opening plan" }, talk)).body;
  const tab = (await as("GET", `/api/artifacts/${doc.id}/doc`)).body.tabs[0].id;
  const put = (markdown, agent) => as("PUT", `/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown, ...(agent ? { as: "agent", name: "Claude" } : {}) }, agent ? talk : {});
  assert.equal((await put("# Shop opening plan\n\nDoors at nine.\n", true)).status, 200);
  const row = async () => (await h.list(ann.ctx.supabase, ann.ctx.user)).find((r) => r.id === doc.id);
  let r = await row();
  assert.equal(r.card?.by?.name, "Claude", JSON.stringify(r.card));
  assert.equal(typeof r.card.job, "string");
  assert.equal(r.card.job, (await as("GET", "/api/made")).body.made?.[0]?.session ?? r.card.job);
  // Ann writes after it: no longer the agent's last
  await new Promise((ok) => setTimeout(ok, 20));
  assert.equal((await put("# Shop opening plan\n\nDoors at ten.\n", false)).status, 200);
  r = await row();
  assert.ok(!r.card?.by, `no agent on it now: ${JSON.stringify(r.card?.by)}`);
});

test("hosted: an agent that only lists the renders puts no name on a card it didn't change; one it saved keeps its name", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host();
  const as = (method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, ann.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const agent = { "x-openrender-session": "token-ann", "x-openrender-agent": "Claude" };
  const mine = (await as("POST", "/api/artifacts", { type: "doc", title: "My own notes" })).body;
  const its = (await as("POST", "/api/artifacts", { type: "doc", title: "Its plan" }, { ...agent, "x-openrender-made-in": "mjob2" })).body;
  const tab = (await as("GET", `/api/artifacts/${its.id}/doc`)).body.tabs[0].id;
  await as("PUT", `/api/artifacts/${its.id}/doc/tabs/${tab}`, { markdown: "# Its plan\n\nStep one.\n", as: "agent", name: "Claude" }, agent);
  // cards as an older row has them: none, and the agent's one made before tonight's fields
  await ann.ctx.supabase.from("renders").update({ card: null }).eq("id", mine.id);
  const row = async (id) => (await h.list(ann.ctx.supabase, ann.ctx.user)).find((r) => r.id === id);
  assert.equal((await as("GET", "/api/artifacts", null, agent)).status, 200);      // the agent's list_artifacts fills the missing card
  assert.ok(!(await row(mine.id)).card?.by, `no agent on Ann's own: ${JSON.stringify((await row(mine.id)).card)}`);
  assert.equal((await row(its.id)).card?.by?.name, "Claude", "the one it saved keeps its name");
});

test("hosted: a card says an agent asks him something, with the newest question, and says nothing once he has answered", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host();
  const as = (method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, ann.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const agent = { "x-openrender-session": "token-ann", "x-openrender-agent": "Claude" };
  const doc = (await as("POST", "/api/artifacts", { type: "doc", title: "Pricing page v2" })).body;
  const row = async () => (await h.list(ann.ctx.supabase, ann.ctx.user)).find((r) => r.id === doc.id);
  assert.ok(!(await row()).card?.asks, "nothing asked yet");
  // the agent asks: a thread it opened
  const q = (await as("POST", `/api/artifacts/${doc.id}/comments`, { text: "Should the yearly plan show the monthly price too?", as: "agent", name: "Claude" }, agent)).body;
  assert.ok(q.thread?.id || q.id, JSON.stringify(q));
  const tid = q.thread?.id || q.id;
  let r = await row();
  assert.deepEqual({ n: r.card?.asks?.n, thread: r.card?.asks?.thread, by: r.card?.asks?.by }, { n: 1, thread: tid, by: "Claude" });
  assert.match(r.card.asks.text, /yearly plan/);
  // Ann answers: no longer waiting
  assert.equal((await as("POST", `/api/artifacts/${doc.id}/comments/${tid}/messages`, { text: "Yes, both." })).status < 300, true);
  r = await row();
  assert.ok(!r.card?.asks, `answered: ${JSON.stringify(r.card?.asks)}`);
  // a card from before cards said it (shape 3) gets it from its comments alone
  await as("POST", `/api/artifacts/${doc.id}/comments`, { text: "And the student price?", as: "agent", name: "Claude" }, agent);
  await ann.ctx.supabase.from("renders").update({ card: { ...(await row()).card, v: 3, asks: undefined } }).eq("id", doc.id);
  r = await row();
  assert.equal(r.card?.asks?.n, 1);
  assert.equal(r.card?.v, 4);
});
