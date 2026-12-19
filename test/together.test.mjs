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

test("on the page: an arrow beside the title with the others, and nothing for one made alone", async () => {
  const { document } = makeWindow();
  const went = [];
  Object.assign(globalThis, {
    document, innerWidth: 1200, innerHeight: 800, window: { addEventListener() {}, removeEventListener() {} }, addEventListener() {}, removeEventListener() {},
    getComputedStyle: () => ({ getPropertyValue: () => "" }), localStorage: { getItem: () => null, setItem() {} },
    fetch: (u, o) => realFetch(String(u).startsWith("/") ? S.url + u : u, o),
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
  Object.defineProperty(globalThis, "location", { configurable: true, value: { search: "", pathname: "/", get href() { return ""; }, set href(v) { went.push(v); } } });
  const { initTogether, groupsOf } = await import("../viewer/together.js");
  const a = await make("doc", "First <b>one</b>", "page-session"), alone = await make("doc", "Alone", "alone-session");
  const bar = () => { document.body.innerHTML = '<div class="title-wrap"></div>'; };
  const until = async (fn) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(String(fn)); };
  const btn = () => document.querySelector("#together-btn");
  bar();
  const t = initTogether(a);
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(!btn());
  assert.deepEqual(t.items(), []);
  const b = await make("sheet", "Second", "page-session");
  t.onEvent({ type: "created", id: b.id });
  await until(btn);
  assert.equal(btn().getAttribute("aria-label"), "Made together: 2 renders");
  btn().click();
  const rows = document.querySelectorAll(".menu button");
  assert.deepEqual(rows.map((r) => r.querySelector(".label").textContent), ["First <b>one</b>", "Second", "Show them on the home page"]);
  assert.equal(rows[0].getAttribute("aria-checked"), "true");
  rows[1].click();
  assert.deepEqual(went, [b.url]);
  assert.equal(initTogether(a, { home: () => false }).items().length, 0, "not read yet");
  bar();
  const none = initTogether(await make("doc", "By hand"));
  assert.deepEqual(none.items(), []);
  assert.deepEqual([...groupsOf([a, b, alone, { id: "x" }])], [[a.session, 2]]);
});
