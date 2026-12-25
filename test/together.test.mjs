// Renders made together (lib/store.mjs together, viewer/together.js): what one agent session made is kept with each and
// listed on its page; a person's renders, copies and an agent that names no session have none.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
const realFetch = fetch;
const call = async (method, p, body, session) => {
  const r = await realFetch(S.url + p, { method, headers: { "content-type": "application/json", ...(session ? { "x-openrender-session": session } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};
const make = (type, title, session) => call("POST", "/api/artifacts", { type, title }, session);
const names = async (id) => (await call("GET", `/api/artifacts/${id}/together`)).map((a) => a.title);

test("what one session makes is together, in the order it was made, also what it turns a render into or copies", async () => {
  const doc = await make("doc", "Plan", "session-one-1");
  assert.deepEqual(await names(doc.id), [], "one alone has no company");
  const sheet = await make("sheet", "Numbers", "session-one-1");
  await make("doc", "Elsewhere", "session-two-2");
  const mine = await make("doc", "By hand");
  const { hash } = await call("GET", `/api/artifacts/${doc.id}/doc/tabs/t1`);
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "# Plan\n\nGo there.\n", base: hash });
  const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" }, "session-one-1");
  const copy = await call("POST", `/api/artifacts/${mine.id}/duplicate`, {}, "session-one-1");
  assert.deepEqual(await names(sheet.id), ["Plan", "Numbers", deck.title, copy.title]);
  assert.deepEqual(await names(mine.id), []);
  // A person's copy of one, and another session's write to one, belong to nobody new.
  const byHand = await call("POST", `/api/artifacts/${doc.id}/duplicate`, {});
  assert.deepEqual(await names(byHand.id), []);
  await call("PATCH", `/api/artifacts/${mine.id}`, { title: "Still by hand" }, "session-two-2");
  assert.equal((await call("GET", `/api/artifacts/${mine.id}`)).session, undefined);
  // Deleted: gone from the list; brought back: there again.
  const { trashId } = await call("DELETE", `/api/artifacts/${sheet.id}`);
  assert.equal((await names(doc.id)).length, 3);
  await call("POST", `/api/trash/${trashId}/restore`);
  assert.equal((await names(doc.id)).length, 4);
});

test("the session's own name is nowhere to be read, and one that isn't a name counts as none", async () => {
  const a = await make("doc", "Secretive", "very-own-session"), all = JSON.stringify([a, await call("GET", "/api/artifacts"), await call("GET", `/api/artifacts/${a.id}`)]);
  assert.ok(!all.includes("very-own-session"));
  assert.ok(!fs.readFileSync(path.join(S.dataDir, "artifacts", a.id, "artifact.json"), "utf8").includes("very-own-session"));
  assert.match(a.session, /^s[0-9a-f]{12}$/);
  for (const bad of ["a", "x".repeat(80), "two words", "<b>bold</b>"]) assert.equal((await make("doc", "Odd", bad)).session, undefined, bad);
});

const related = (id, ...more) => call("GET", `/api/artifacts/${id}/related`, undefined, ...more);
const titles = (list) => list.map((a) => a.title);

test("related: what it was made from, what was made from it, what its session made", async () => {
  const doc = await make("doc", "Ride plan", "rel-session-1");
  const { hash } = await call("GET", `/api/artifacts/${doc.id}/doc/tabs/t1`);
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "# Ride plan\n\n## Route\n\nUp the hill.\n", base: hash });
  const deck = await call("POST", `/api/artifacts/${doc.id}/turn-into`, { to: "slides" }, "rel-session-1");
  const board = await make("whiteboard", "Ideas", "rel-session-1");
  const copy = await call("POST", `/api/artifacts/${doc.id}/duplicate`, {});
  await make("doc", "Someone else's", "rel-session-2");
  let r = await related(doc.id);
  assert.equal(r.from, null);
  assert.deepEqual(titles(r.made), [deck.title, copy.title], "the deck and the copy were made from it");
  assert.deepEqual(titles(r.together), [deck.title, "Ideas"], "what the session made with it, not itself");
  assert.equal(r.made[0].type, "slides");
  assert.equal(r.made[0].url, `/a/${deck.id}`);
  r = await related(deck.id);
  assert.deepEqual(r.from, { id: doc.id, title: "Ride plan", url: `/a/${doc.id}`, type: "doc" });
  assert.deepEqual(titles(r.made), []);
  assert.deepEqual(titles(r.together), ["Ride plan", "Ideas"]);
  // A person's render has no session: only what was made from it and what it came from.
  r = await related(copy.id);
  assert.deepEqual([r.from?.title, r.made.length, r.together.length], ["Ride plan", 0, 0]);
  // The original in the trash: still named, no address; what was made from it is not listed from the trash.
  const { trashId } = await call("DELETE", `/api/artifacts/${doc.id}`);
  r = await related(deck.id);
  assert.deepEqual([r.from.title, r.from.url, r.from.type], ["Ride plan", null, null]);
  assert.deepEqual(titles(r.together), ["Ideas"]);
  await call("POST", `/api/trash/${trashId}/restore`);
  assert.deepEqual(titles((await related(board.id)).together), ["Ride plan", deck.title]);
  assert.equal((await realFetch(`${S.url}/api/artifacts/${doc.id}/related`, { method: "POST" })).status, 405);
});

test("a request may name the session a render is made in apart from its own (the hosted MCP's conversation)", async () => {
  const mk = async (title, session, madeIn) => (await realFetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json", "x-openrender-session": session, ...(madeIn ? { "x-openrender-made-in": madeIn } : {}) }, body: JSON.stringify({ type: "doc", title }) })).json();
  const one = await mk("Talk one A", "token-session", "mconversation1");
  await mk("Talk one B", "token-session", "mconversation1");
  await mk("Talk two", "token-session", "mconversation2");
  assert.deepEqual(titles((await related(one.id)).together), ["Talk one B"], "the same token in another conversation is not together");
  assert.equal((await mk("Odd", "token-session", "not a name")).session, (await mk("Odd too", "token-session")).session, "one that isn't a name counts as none");
});

test("on the page: an arrow beside the title opens the Related list, and nothing for one with none", async () => {
  const { document } = makeWindow();
  const went = [];
  Object.assign(globalThis, {
    document, innerWidth: 1200, innerHeight: 800, window: { addEventListener() {}, removeEventListener() {} }, addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }), localStorage: { getItem: () => null, setItem() {} },
    fetch: (u, o) => realFetch(String(u).startsWith("/") ? S.url + u : u, o),
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
  Object.defineProperty(globalThis, "location", { configurable: true, value: { search: "", pathname: "/", get href() { return ""; }, set href(v) { went.push(v); } } });
  const { initRelated, groupsOf } = await import("../viewer/together.js");
  const a = await make("doc", "First <b>one</b>", "page-session"), alone = await make("doc", "Alone", "alone-session");
  const bar = () => { document.body.innerHTML = '<div class="title-wrap"></div>'; };
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(String(fn)); };
  const btn = () => document.querySelector("#together-btn");
  bar();
  const t = initRelated(a);
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(!btn());
  assert.deepEqual(t.items(), []);
  const b = await make("sheet", "Second", "page-session");
  const c = await call("POST", `/api/artifacts/${a.id}/duplicate`, {});
  t.onEvent({ type: "created", id: b.id });
  await until(btn);
  assert.equal(btn().getAttribute("aria-label"), "Related: 2 renders");
  btn().click();
  const menu = document.querySelector(".menu");
  assert.deepEqual([...menu.querySelectorAll(".menu-head, [class*=head]")].map((h) => h.textContent).filter(Boolean), ["Made from it", "Also made in the same agent session"]);
  const rows = menu.querySelectorAll("button");
  assert.deepEqual(rows.map((r) => r.querySelector(".label").textContent), [c.title, "Second", "Show them on the home page"]);
  rows[1].click();
  assert.deepEqual(went, [b.url]);
  const later = initRelated(a, { home: () => false });
  assert.equal(later.items().length, 0, "not read yet");
  await until(() => later.items().length);
  assert.ok(!later.items().some((x) => /home page/.test(x.label || "")), "no home page to show them on");
  bar();
  const none = initRelated(await make("doc", "By hand"));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(none.items(), []);
  assert.ok(!btn());
  assert.deepEqual([...groupsOf([a, b, alone, { id: "x" }])], [[a.session, 2]]);
});

test("related: on a design system, the renders that use it, a dashboard with its look too", async () => {
  const sys = await make("design-system", "Harbour"), other = await make("design-system", "Another");
  assert.deepEqual((await related(sys.id)).used, []);
  const design = await call("POST", "/api/artifacts", { type: "design", title: "Home page", designSystem: sys.id });
  await call("POST", "/api/artifacts", { type: "design", title: "Not on it", designSystem: other.id });
  const doc = await make("doc", "Plan"), dash = await make("data", "Sales");
  assert.equal((await related(doc.id)).used, undefined, "only a design system has them");
  await call("PATCH", `/api/artifacts/${doc.id}`, { designSystem: sys.id });
  const put = await call("POST", `/api/artifacts/${dash.id}/dash/write`, { writes: [{ op: "set", path: "dash/look", data: { system: { name: "Harbour", designSystem: sys.id } } }] });
  assert.ok(!put.error, JSON.stringify(put));
  assert.deepEqual(titles((await related(sys.id)).used), ["Home page", "Plan", "Sales"]);
  await call("PATCH", `/api/artifacts/${doc.id}`, { designSystem: null });
  await call("DELETE", `/api/artifacts/${design.id}`);
  assert.deepEqual(titles((await related(sys.id)).used), ["Sales"]);
});
