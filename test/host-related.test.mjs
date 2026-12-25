// A render's Related list on the hosted site (site/lib/supabase/host.mjs related): what it was made from, what was made
// from it, and what one agent conversation made, read from the person's own rows, never anyone else's; and the label of
// a conversation (agent.mjs madeIn). The database is the in-memory stand-in (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { hosted } from "./fake-supabase.mjs";

// The site's own packages aren't installed in a fresh clone (site/node_modules): madeIn never calls the client, so a
// stand-in for supabase-js is enough, as in host-agent.test.mjs.
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (s, c, next) => (s === "@supabase/supabase-js" ? { url: "data:text/javascript,export const createClient = () => ({});", shortCircuit: true } : next(s, c));`)}`);
const { madeIn } = await import("../site/lib/supabase/agent.mjs");

const titles = (list) => list.map((a) => a.title);

test("hosted: made from, made from it and made in the same conversation, only the person's own", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.host();
  const as = (who, method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, who.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const talk = (n) => ({ "x-openrender-session": "token-ann", "x-openrender-made-in": `mtalk${n}` });
  const doc = (await as(ann, "POST", "/api/artifacts", { type: "doc", title: "Ride plan" }, talk(1))).body;
  const tab = (await as(ann, "GET", `/api/artifacts/${doc.id}/doc/tabs/t1`)).body;
  await as(ann, "PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "# Ride plan\n\n## Route\n\nUp the hill.\n", base: tab.hash });
  const deck = await as(ann, "POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" }, talk(1));
  assert.equal(deck.status, 201, JSON.stringify(deck.body));
  const board = (await as(ann, "POST", "/api/artifacts", { type: "whiteboard", title: "Ideas" }, talk(1))).body;
  await as(ann, "POST", "/api/artifacts", { type: "doc", title: "Another talk" }, talk(2));
  const copy = (await as(ann, "POST", `/api/artifacts/${doc.id}/duplicate`, {})).body;
  // Bob's, made under the same labels, are never Ann's.
  await as(bob, "POST", "/api/artifacts", { type: "doc", title: "Bob's" }, talk(1));
  let r = (await as(ann, "GET", `/api/artifacts/${doc.id}/related`)).body;
  assert.equal(r.from, null);
  assert.deepEqual(titles(r.made), [deck.body.title, copy.title]);
  assert.deepEqual(titles(r.together), [deck.body.title, "Ideas"]);
  assert.deepEqual(r.made[0], { id: deck.body.id, type: "slides", title: deck.body.title, url: `/a/${deck.body.id}` });
  r = (await as(ann, "GET", `/api/artifacts/${deck.body.id}/related`)).body;
  assert.deepEqual(r.from, { id: doc.id, type: "doc", title: "Ride plan", url: `/a/${doc.id}` });
  assert.deepEqual(titles(r.together), ["Ride plan", "Ideas"]);
  assert.deepEqual(titles((await as(ann, "GET", `/api/artifacts/${board.id}/related`)).body.together), ["Ride plan", deck.body.title]);
  assert.equal((await as(bob, "GET", `/api/artifacts/${doc.id}/related`)).status, 404, "someone else's render isn't there");
  assert.equal((await as(ann, "POST", `/api/artifacts/${doc.id}/related`, {})).status, 405);
  // The original in the trash: named, no address (asked a minute later: what is kept is a minute old).
  await as(ann, "DELETE", `/api/artifacts/${doc.id}`);
  const fresh = w.newHost();
  const again = await fresh.handle({ method: "GET", url: `/api/artifacts/${copy.id}/related`, headers: {}, body: null }, ann.ctx);
  const from = JSON.parse(again.body.toString()).from;
  assert.deepEqual([from.title, from.url], ["Ride plan", null]);
});

test("a conversation's label: the same MCP session the same, another or none never", () => {
  const ctx = (s, mcpSession) => ({ agent: { session: s }, mcpSession });
  assert.equal(madeIn(ctx("tok", "abc-1")), madeIn(ctx("tok", "abc-1")));
  assert.notEqual(madeIn(ctx("tok", "abc-1")), madeIn(ctx("tok", "abc-2")));
  assert.notEqual(madeIn(ctx("tok", "abc-1")), madeIn(ctx("other", "abc-1")), "another token's conversation of the same id");
  assert.notEqual(madeIn(ctx("tok")), madeIn(ctx("tok")), "a client that sends none: each call on its own");
  assert.match(madeIn(ctx("tok", "abc-1")), /^m[0-9a-f]{15}$/);
  assert.notEqual(madeIn(ctx("tok", "bad id\n")), madeIn(ctx("tok", "bad id\n")));
});

test("hosted: a deck sees its doc changed, though the doc was changed on another instance, and takes it in", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob");
  const two = w.newHost(), three = w.newHost();
  const doc = await ann.doc("Club ride", "# Club ride\n\n## The goal\n\nSixty riders by spring.\n");
  const deck = (await ann.call("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides" })).body;
  assert.equal((await ann.call("GET", `/api/artifacts/${deck.id}/deck/doc`)).body.changes, null);
  const tab = (await ann.call("GET", `/api/artifacts/${doc}/doc/tabs/t1`, null, two)).body;
  assert.equal((await ann.call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "# Club ride\n\n## The goal\n\nSeventy riders by spring.\n\n## Food\n\nCake.\n", base: tab.hash }, two)).status, 200);
  const c = (await ann.call("GET", `/api/artifacts/${deck.id}/deck/doc`, null, three)).body.changes;
  assert.deepEqual([c.changed.map((x) => x.title), c.added.map((x) => x.title)], [["The goal"], ["Food"]]);
  const plan = (await ann.call("POST", `/api/artifacts/${deck.id}/deck/doc`, { do: "plan" }, three)).body;
  assert.equal((await ann.call("POST", `/api/artifacts/${deck.id}/deck/ops`, { ops: plan.ops }, three)).status, 200);
  assert.equal((await ann.call("POST", `/api/artifacts/${deck.id}/deck/doc`, { do: "done", hash: plan.hash }, two)).body.ok, true);
  assert.equal((await ann.call("GET", `/api/artifacts/${deck.id}/deck/doc`)).body.changes, null, "taken in, on every instance");
  assert.equal((await ann.call("GET", `/api/artifacts/${deck.id}/deck`)).body.deck.slides.length, 3);
  assert.equal((await bob.call("GET", `/api/artifacts/${deck.id}/deck/doc`)).status, 404);
});

test("hosted: a design made from a whiteboard another instance holds: under its Related at once, and said as made from it; someone else's whiteboard is never named", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), one = w.newHost(), two = w.newHost();
  const as = (who, h, method, url, body, more = {}) => h.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...more }, body: body ? Buffer.from(JSON.stringify(body)) : null }, who.ctx)
    .then((r) => ({ status: r.status, body: JSON.parse(r.body.toString() || "null") }));
  const talk = { "x-openrender-session": "token-ann", "x-openrender-made-in": "mtalkboard1", "x-openrender-agent": "Claude" };
  const board = (await as(ann, one, "POST", "/api/artifacts", { type: "whiteboard", title: "Sign-up flow" })).body;
  assert.deepEqual((await as(ann, one, "GET", `/api/artifacts/${board.id}/related`)).body.made, []);
  const since = (await as(ann, one, "GET", "/api/made")).body.now;
  const d = (await as(ann, two, "POST", "/api/artifacts", { type: "design", title: "Sign-up screens", from: board.id }, talk)).body;
  assert.equal(d.origin?.duplicatedFrom, board.id);
  // asked fresh, the instance that read it a moment ago has it too
  assert.deepEqual(titles((await as(ann, one, "GET", `/api/artifacts/${board.id}/related?fresh=1`)).body.made), ["Sign-up screens"]);
  assert.deepEqual((await as(ann, one, "GET", `/api/made?since=${encodeURIComponent(since)}`)).body.made.map((a) => [a.title, a.from]), [["Sign-up screens", board.id]]);
  assert.equal((await as(ann, one, "GET", `/api/artifacts/${d.id}/related`)).body.from?.title, "Sign-up flow");
  // Bob names Ann's whiteboard: his design is made, from nothing
  const his = await as(bob, two, "POST", "/api/artifacts", { type: "design", title: "Bob's", from: board.id });
  assert.equal(his.status, 201);
  assert.equal(his.body.origin, undefined);
  assert.deepEqual(titles((await as(ann, one, "GET", `/api/artifacts/${board.id}/related?fresh=1`)).body.made), ["Sign-up screens"]);
});

test("hosted: a design system's page names what uses it, only the person's own; /system gives a design its colours, type styles and fonts by name", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob");
  const sys = (await ann.call("POST", "/api/artifacts", { type: "design-system", title: "Harbour" })).body;
  const tokens = { color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "sea", value: "#1f5fa8" }, { name: "action", value: "{sea}" }] }, type: { families: { sans: "Inter, sans-serif" }, groups: [{ name: "Text", family: "sans", styles: [{ name: "h1", fontSize: 40, lineHeight: 1.1, fontWeight: 700 }] }] } };
  assert.equal((await ann.call("POST", `/api/artifacts/${sys.id}/ds/files`, { files: { "tokens.json": JSON.stringify(tokens) } })).status, 200);
  const design = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Home page", designSystem: sys.id })).body;
  await ann.call("POST", "/api/artifacts", { type: "design", title: "Not on it", designSystem: null });
  const dash = (await ann.call("POST", "/api/artifacts", { type: "data", title: "Sales" })).body;
  assert.equal((await ann.call("POST", `/api/artifacts/${dash.id}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: { system: { name: "Harbour", designSystem: sys.id } } }] })).status, 200);
  assert.deepEqual(titles((await ann.call("GET", `/api/artifacts/${sys.id}/related?fresh=1`)).body.used), ["Home page", "Sales"]);
  assert.equal((await bob.call("GET", `/api/artifacts/${sys.id}/related`)).status, 404);
  // on another instance, that holds neither
  const got = (await ann.call("GET", `/api/artifacts/${design.id}/system`, null, w.newHost())).body;
  assert.deepEqual(got.kit.colors, [{ name: "sea", value: "#1f5fa8" }, { name: "action", value: "#1f5fa8" }]);
  assert.deepEqual(got.kit.styles.map((s) => [s.name, s.size, s.weight]), [["h1", 40, 700]]);
  assert.deepEqual(got.kit.fonts, [{ name: "sans", first: "Inter" }]);
});
