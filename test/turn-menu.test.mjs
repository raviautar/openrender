// The "Turn into" menu (viewer/turn-menu.js): what each kind of render offers, and the request for the agent, which only
// goes into the chat box.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

globalThis.document = makeWindow().document;
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.location = { href: "/a/x", pathname: "/a/x", origin: "http://localhost", hash: "" };
after(() => setTimeout(() => process.exit(), 50));       // the toasts' own clocks
const sent = [];
globalThis.fetch = async (u, o) => { sent.push([String(u), o?.method, o?.body]); return { ok: true, status: 201, headers: new Map(), json: async () => ({ id: "n", url: "/a/n" }), text: async () => JSON.stringify({ id: "n", url: "/a/n" }) }; };
const { turnItems } = await import("../viewer/turn-menu.js");
const names = (type, o) => { const [m] = turnItems({ id: "x", type }, o); return m ? m.items.map((i) => (i === "-" ? "-" : i.items ? [i.label, ...i.items.map((x) => x.label)] : i.label)) : null; };
const ASK = "Ask your agent to do it";

test("each kind offers what it can be made into, and a kind with nothing has no item", () => {
  assert.deepEqual(names("slides"), ["Doc", "Design", "-", [ASK, "Doc", "Design"]]);
  assert.deepEqual(names("doc"), ["Slides", "-", ASK]);
  assert.deepEqual(names("whiteboard"), ["Doc", "Slides", "-", [ASK, "Doc", "Slides"]]);
  assert.deepEqual(names("sheet"), ["Dashboard", "-", ASK]);
  assert.deepEqual(names("data"), ["Doc", "Slides", "-", [ASK, "Doc", "Slides"]]);
  assert.deepEqual(names("data", { info: { browser: false } }), [[ASK, "Doc", "Slides"]], "with no browser to read its page, only the agent can");
  for (const type of ["design", "design-system", "code"]) assert.equal(names(type), null, type);
});

test("Ask the agent fills the chat box and sends nothing", () => {
  const typed = [];
  const [m] = turnItems({ id: "x", type: "sheet" }, { chat: () => ({ open: (t) => typed.push(t) }) });
  m.items.at(-1).onSelect();
  assert.equal(typed.length, 1);
  assert.match(typed[0], /^Turn this sheet into a dashboard, as a new render\./);
  assert.deepEqual(sent, []);
});

test("choosing a kind saves what was typed first, sends the filters as they are set, and opens the new one", async () => {
  const order = [];
  const [m] = turnItems({ id: "x", type: "data" }, { before: async () => order.push("saved"), params: () => ({ who: "Ana" }) });
  await m.items[0].onSelect();
  assert.deepEqual(order, ["saved"]);
  assert.match(sent[0][0], /\/api\/artifacts\/x\/turn-into$/);
  const { mid, ...asked } = JSON.parse(sent[0][2]);
  assert.deepEqual(asked, { to: "doc", params: { who: "Ana" } });
  assert.equal(location.href, "/a/n");
});

test("nothing is made while edits can't be saved, nor twice when it is chosen again or its answer never came", async () => {
  const kept = new Map(), answer = globalThis.fetch;
  globalThis.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  const said = () => document.querySelectorAll(".toast").map((t) => t.textContent);
  sent.length = 0;
  const item = (o) => turnItems({ id: "y", type: "slides" }, o)[0].items[0];
  await item({ before: async () => false }).onSelect();
  assert.equal(sent.length, 0);
  assert.ok(said().some((t) => /aren't saved yet/.test(t)));
  let go;
  const slow = item({ before: () => new Promise((r) => { go = r; }) }).onSelect();
  await item().onSelect();
  assert.equal(sent.length, 0, "the first one is still at it");
  globalThis.fetch = async (...a) => { await answer(...a); throw new TypeError("Failed to fetch"); };
  go();
  await slow;
  assert.ok(said().some((t) => /isn't made twice/.test(t)));
  globalThis.fetch = answer;
  await item().onSelect();
  await item().onSelect();
  const mids = sent.map((x) => JSON.parse(x[2]).mid);
  assert.equal(mids[0], mids[1], "asked again: the same request");
  assert.notEqual(mids[1], mids[2], "answered: the next one is new");
});
