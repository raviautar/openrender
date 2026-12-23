// A render's Related list on the hosted site (site/lib/supabase/host.mjs related): what it was made from, what was made
// from it, and what one agent conversation made, read from the person's own rows, never anyone else's; and the label of
// a conversation (agent.mjs madeIn). The database is the in-memory stand-in (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { madeIn } from "../site/lib/supabase/agent.mjs";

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
