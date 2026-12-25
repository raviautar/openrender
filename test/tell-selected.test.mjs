// What he has selected goes to the server for his agent, from the window he is in: two windows on one render, the one he
// comes back to says its own again (it said nothing new while its selection stayed the same, so the other window's
// stood); unchanged, nothing more is sent; a read-only page sends nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tellSelected } from "../viewer/tell-selected.js";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const target = () => { const on = {}; return { on, addEventListener: (k, f) => { (on[k] ||= []).push(f); }, fire: (k) => (on[k] || []).forEach((f) => f()) }; };

test("two windows: the one he comes back to says its selection again", async () => {
  const server = [];
  const mk = (items) => { const doc = { ...target(), visibilityState: "visible", hasFocus: () => true }, win = target(); const t = tellSelected({ id: "d1" }, () => items, { send: (x) => server.push(x), doc, win, every: 10, hold: 5 }); return { doc, win, t }; };
  const a = mk(["the artboard Home (home.dc.html)"]);
  await wait(60);
  a.doc.visibilityState = "hidden";
  const b = mk(["the artboard Pricing (pricing.dc.html)"]);
  await wait(60);
  assert.deepEqual(server.at(-1), ["the artboard Pricing (pricing.dc.html)"]);
  const n = server.length;
  await wait(60);
  assert.equal(server.length, n, "nothing more while nothing changes");
  // back to window one
  b.doc.visibilityState = "hidden"; a.doc.visibilityState = "visible"; a.doc.fire("visibilitychange");
  await wait(60);
  assert.deepEqual(server.at(-1), ["the artboard Home (home.dc.html)"]);
  // a click into window two, beside it
  b.doc.visibilityState = "visible"; b.win.fire("focus");
  await wait(60);
  assert.deepEqual(server.at(-1), ["the artboard Pricing (pricing.dc.html)"]);
  a.t.stop(); b.t.stop();
});

test("a page that opens with nothing picked says so: what a page that is gone had picked stops counting", async () => {
  const server = [], doc = { ...target(), visibilityState: "visible", hasFocus: () => true }, win = target();
  const t = tellSelected({ id: "d1" }, () => [], { send: (x) => server.push(x), doc, win, every: 10, hold: 5 });
  await wait(60);
  assert.deepEqual(server, [[]]);
  t.stop();
});

test("a read-only page says nothing", () => {
  assert.equal(tellSelected({ id: "d1", readOnly: true }, () => ["x"], { send: () => { throw new Error("sent"); } }), null);
});

test("on a slow line one goes at a time, the newest after it; only a page that is going asks for it to be kept", async () => {
  const was = globalThis.fetch, asked = [], answer = [];
  let t;
  globalThis.fetch = (url, o) => { asked.push([JSON.parse(o.body).items, !!o.keepalive]); return new Promise((r) => answer.push(r)); };
  try {
    let items = ["one"];
    const doc = { ...target(), visibilityState: "visible", hasFocus: () => true }, win = target();
    t = tellSelected({ id: "d1" }, () => items, { doc, win, every: 10, hold: 5 });
    await wait(60); items = ["two"]; await wait(60); items = ["three"]; await wait(60);
    assert.deepEqual(asked, [[["one"], false]], "the others wait for its answer");
    answer[0]({ ok: true }); await wait(20);
    assert.deepEqual(asked.slice(1), [[["three"], false]], "the newest, not the one in between");
    items = ["four"]; await wait(40); win.fire("pagehide");
    assert.deepEqual(asked.slice(2), [[[], true]], "going: nothing is picked here any more, at once");
    answer[1]({ ok: true }); await wait(20);
    assert.equal(asked.length, 3, "and nothing after it");
  } finally { t?.stop(); globalThis.fetch = was; }
});

test("on a line that died one without an answer is given up, and what is picked now is said", async () => {
  const was = globalThis.fetch, asked = [];
  let t;
  globalThis.fetch = (url, o) => { asked.push(JSON.parse(o.body).items); return asked.length > 1 ? Promise.resolve({ ok: true }) : new Promise((_, no) => o.signal?.addEventListener("abort", () => no(o.signal.reason))); };
  try {
    let items = ["one"];
    t = tellSelected({ id: "d1" }, () => items, { doc: { ...target(), visibilityState: "visible", hasFocus: () => true }, win: target(), every: 10, hold: 5, wait: 150 });
    await wait(60); items = ["two"]; await wait(40);
    assert.deepEqual(asked, [["one"]]);
    for (let i = 0; i < 100 && asked.length < 2; i++) await wait(20);
    assert.deepEqual(asked, [["one"], ["two"]]);
  } finally { t?.stop(); globalThis.fetch = was; }
});
