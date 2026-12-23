// An agent's first writing of a render it made itself is how the render began, not a change: the page shows no
// "Claude changed this" card for it and offers no Undo that would empty the render. Its later changes are cards as ever.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
const realFetch = globalThis.fetch;      // the fake page below puts its own in place
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

await import("./doc-dom.mjs");
const { createLive } = await import("../viewer/agent-live.js");

async function ok(method, p, body, headers = {}) {
  const r = await realFetch(S.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const v = await r.json();
  assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(v)}`);
  return v;
}
const AG = { as: "agent", name: "Claude" };
const made = async (session) => (await ok("POST", "/api/artifacts", { type: "doc", title: "Club plan" }, session ? { "x-openrender-session": session } : {})).id;
const write = (id, session) => ok("POST", `/api/artifacts/${id}/doc/tabs/t1/edits`, { edits: [{ append: "We run on Tuesdays. Mia brings water." }], ...AG }, { "x-openrender-session": session });
const changes = async (id) => (await ok("GET", `/api/artifacts/${id}/agent`)).changes;

test("the agent's first writing of a doc it made in this session is marked first", async () => {
  const id = await made("walk-session-1");
  await write(id, "walk-session-1");
  const [c] = await changes(id);
  assert.equal(c.first, true);
});

test("a doc a person made, or another agent session made, gets an ordinary change", async () => {
  const byPerson = await made(null);
  await write(byPerson, "walk-session-2");
  assert.equal((await changes(byPerson))[0].first, undefined);
  const byOther = await made("walk-session-3");
  await write(byOther, "walk-session-4");
  assert.equal((await changes(byOther))[0].first, undefined);
});

const at = (ms) => new Date(1e12 + ms).toISOString();
const change = (id, ms, more = {}) => ({ id, agent: { name: "Claude", kind: "agent" }, at: at(ms), startedAt: at(ms), writes: 1, summary: "10 paragraphs added", places: [], ...more });

test("the page shows no card for a first writing, on opening or live, and a card for the change after it", () => {
  let t = 1e12 + 60000;
  const L = createLive({ now: () => t });
  L.load({ now: at(60000), writing: [], changes: [change("c1", 0, { first: true })] });
  assert.equal(L.view().card, null, "opened after the agent filled it");
  L.event({ state: "wrote", agent: { name: "Claude" }, change: change("c1", 1000, { first: true }) });
  t += 10000;
  assert.equal(L.view().card, null, "watched while the agent filled it");
  L.event({ state: "wrote", agent: { name: "Claude" }, change: change("c2", 80000) });
  t += 10000;
  assert.equal(L.view().card?.id, "c2");
  assert.equal(L.view().more, 0);
});
