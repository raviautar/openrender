// When a dashboard loads its sources again by itself (viewer/dash-refresh.js): on the interval, never while the page is
// hidden or something is being edited, and at once when one that fell due meanwhile shows again. On the page itself:
// dash-page.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dataAge, keepFresh, minutesOf, everyText, INTERVALS } from "../viewer/dash-refresh.js";
import { startServer } from "./helpers.mjs";

function page({ minutes = 5 } = {}) {
  const on = [], p = { t: 1e9, minutes, editing: false, loads: 0, hold: null };
  p.doc = { visibilityState: "visible", addEventListener: (_, fn) => on.push(fn) };
  p.last = p.t;
  const was = globalThis.setInterval;
  globalThis.setInterval = () => 0;
  p.f = keepFresh({ every: () => p.minutes, last: () => p.last, busy: async () => p.editing, doc: p.doc, now: () => p.t, go: async () => { p.loads++; await p.hold; p.last = p.t; } });
  globalThis.setInterval = was;
  p.pass = (min) => { p.t += min * 60000; return p.f.look(); };
  p.show = (v) => { p.doc.visibilityState = v; return Promise.all(on.map((fn) => fn())); };
  return p;
}

test("it loads once each interval, and never with none picked", async () => {
  const p = page();
  await p.pass(4); assert.equal(p.loads, 0);
  await p.pass(1); assert.equal(p.loads, 1);
  await p.pass(1); assert.equal(p.loads, 1);
  await p.pass(4); assert.equal(p.loads, 2);
  p.minutes = 0;
  await p.pass(600); assert.equal(p.loads, 2);
});

test("a hidden page stays as it is, and loads once as soon as it shows", async () => {
  const p = page();
  await p.show("hidden");
  for (let i = 0; i < 20; i++) await p.pass(5);
  assert.equal(p.loads, 0);
  await p.show("visible");
  assert.equal(p.loads, 1);
  await p.show("hidden"); await p.show("visible");
  assert.equal(p.loads, 1, "not due yet");
});

test("while something is edited it waits; then it goes. One that is still loading isn't started twice", async () => {
  const p = page();
  p.editing = true;
  await p.pass(30); assert.equal(p.loads, 0);
  p.editing = false;
  await p.f.look(); assert.equal(p.loads, 1);
  let done; p.hold = new Promise((r) => { done = r; });
  const slow = p.pass(5);
  await new Promise((r) => setImmediate(r));
  assert.equal(await p.pass(5), false);
  assert.equal(p.loads, 2);
  done(); await slow;
});

test("the minutes as they are written, odd ones too", () => {
  assert.equal(minutesOf(null), 0);
  for (const [m, n] of [[5, 5], [0, 0], [-3, 0], ["x", 0], [99999, 1440], [null, 0]]) assert.equal(minutesOf({ refresh: { minutes: m } }), n);
  assert.equal(everyText(7), "Every 7 minutes");
  assert.equal(everyText(120), "Every 2 hours");
  for (const [m, text] of INTERVALS) assert.equal(everyText(m), text);
});

test("the server keeps the interval beside the other settings, and says what one is when it isn't", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
    const { id } = await call("POST", "/api/artifacts", { type: "data", title: "T" });
    const write = (op, data) => call("POST", `/api/artifacts/${id}/dash/write`, { as: "agent", name: "A", writes: [{ op, path: "dash/settings", data }] });
    assert.equal((await write("update", { refresh: { minutes: 15 } })).status, 200);
    assert.equal((await write("update", { customLook: { a: 1 } })).status, 200);
    assert.deepEqual((await call("GET", `/api/artifacts/${id}/dash`)).settings, { refresh: { minutes: 15 }, customLook: { a: 1 } });
    for (const bad of [{ minutes: 0.5 }, { minutes: "5" }, { minutes: 5000 }, 5, { every: 5 }]) {
      const r = await write("update", { refresh: bad });
      assert.ok(r.status === 400 || bad.every, JSON.stringify(bad));
      if (r.status === 400) assert.match(r.error, /whole minutes from 1 to 1440/);
    }
  } finally { await s.stop(); }
});

test("how old the figures are: a sheet's of its last change, a file's of when it came in, the others of when they were read", () => {
  const sheet = { source: { kind: "sheet" } }, file = { source: { kind: "file" }, updated: { at: "2026-01-02T10:00:00Z" } }, url = { source: { kind: "url" }, updated: { at: "2026-02-27T10:00:00Z" } }, now = "2026-03-01T09:00:00Z";
  const of = (d) => dataAge(Object.fromEntries(d.map(([id, x]) => [id, x])), new Map(d.map(([id, , r]) => [id, r])));
  assert.deepEqual(of([["a", sheet, { at: now, came: "2026-02-03T08:00:00Z", place: { to: "2026-01-31" } }], ["b", sheet, { at: now, came: "2026-02-01T08:00:00Z", place: {} }]]), { at: "2026-02-03T08:00:00Z", to: "2026-01-31", all: true });
  assert.deepEqual(of([["a", file, { at: now }]]), { at: "2026-01-02T10:00:00Z", all: true });
  assert.deepEqual(of([["a", file, { at: now }], ["b", url, { at: now }]]), { at: now, all: false });
  assert.equal(of([["a", sheet, { status: "loading" }]]), null);
});
