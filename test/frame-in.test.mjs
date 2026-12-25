// A page in a frame that doesn't come (viewer/frame-in.js): asked for again once the server answers, and said meanwhile.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

const on = {};
globalThis.addEventListener = (t, fn) => { (on[t] ||= []).push(fn); };
const { askedFor } = await import("../viewer/frame-in.js");
const turn = () => new Promise((r) => setImmediate(r));

function setUp(t) {
  mock.timers.enable({ apis: ["setTimeout"] });
  const w = { there: true, asked: 0, again: 0 }, l = [], attrs = {};
  mock.method(globalThis, "fetch", async (url) => { assert.equal(url, "/api/info"); w.asked++; if (!w.there) throw new TypeError("Failed to fetch"); return { ok: true }; });
  t.after(() => { mock.timers.reset(); mock.restoreAll(); });
  w.frame = {
    isConnected: true, addEventListener: (type, fn) => l.push(fn), hasAttribute: (k) => k in attrs, removeAttribute: (k) => { delete attrs[k]; },
    get srcdoc() { return attrs.srcdoc; }, set srcdoc(v) { attrs.srcdoc = v; w.loaded(); },
  };
  w.loaded = () => { for (const fn of l.splice(0)) fn(); };
  w.ask = (away) => { w.coming = true; askedFor(w.frame, () => w.coming, () => { w.again++; w.ask(away); }, away); };
  w.pass = async (s) => { for (let i = 0; i < s * 2; i++) { mock.timers.tick(500); await turn(); await turn(); } };
  return w;
}

test("one that comes is left alone; one a dead line never answers is asked for again after a while, each time later", async (t) => {
  const w = setUp(t);
  w.ask();
  await w.pass(5); w.coming = false; w.loaded(); await w.pass(300);
  assert.deepEqual([w.again, w.asked], [0, 0]);
  w.ask(); await w.pass(16); assert.equal(w.again, 1);
  await w.pass(40); assert.equal(w.again, 1, "a big one on a slow line gets its time");
  await w.pass(10); assert.equal(w.again, 2);
  await w.pass(3000); assert.equal(w.again, 3, "and not for ever while the server answers");
  assert.equal(w.frame.srcdoc, undefined);
});

test("without a line: the frame says so instead of the browser's own page, and its page is asked for as soon as the server answers", async (t) => {
  const w = setUp(t);
  w.there = false; w.ask(); w.loaded();                    // the browser's page for a connection gone loads at once
  await w.pass(3); assert.match(w.frame.srcdoc, /OpenRender can't be reached\. This shows when it's back\./);
  await w.pass(60); assert.equal(w.again, 0);
  w.there = true; await w.pass(6);
  assert.equal(w.again, 1); assert.equal(w.frame.srcdoc, undefined);
  w.coming = false; await w.pass(100); assert.equal(w.again, 1);
  // where something else shows meanwhile (an artboard's picture), nothing is put in the frame
  let away = 0; w.there = false; w.ask(() => { away++; return true; }); w.loaded(); await w.pass(30);
  assert.deepEqual([away, w.frame.srcdoc], [1, undefined]);
  w.frame.isConnected = false; w.there = true; await w.pass(60); assert.equal(w.again, 1, "a frame that is gone isn't asked for");
});
