// When there is something to tell a person who looks elsewhere (viewer/notices.js): an agent that is done with what it
// changed, or that answered; never what they did themselves, what was told before, or an agent that only read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createWork, newsOf, initNotices } from "../viewer/notices.js";

const at = (t) => new Date(t).toISOString(), agent = { name: "Claude", kind: "agent" };
const ev = (state, id = "r1") => ({ type: "agent", id, state, agent });

test("an agent is done when it says so, or after 45 s without a sign; one that was asked has ten minutes to think", () => {
  let t = 1e6;
  const w = createWork({ now: () => t });
  assert.equal(w.due(), null);
  assert.equal(w.sign({ type: "changed", id: "r1", path: "x" }), false, "a person's own edit is no sign");
  w.sign(ev("reading")); t += 30000; w.sign(ev("wrote")); t += 40000;
  assert.deepEqual(w.take(), []);
  t += 6000;
  assert.deepEqual(w.take(), [{ id: "r1", since: 1e6, over: true }]);
  assert.equal(w.due(), null, "told once");
  const from = t;
  w.sign(ev("asked")); t += 120000;
  assert.deepEqual(w.take(), [], "it thinks for two minutes");
  w.sign(ev("wrote")); w.sign(ev("done")); w.sign(ev("done"));
  assert.ok(w.due() <= 1200);
  t += 1200;
  assert.deepEqual(w.take(), [{ id: "r1", since: from, over: true }]);
  w.sign(ev("done")); w.sign(ev("asked")); t += 5000;
  assert.deepEqual(w.take(), [], "asked again right after: at work");
  w.sign({ type: "deleted", id: "r1" });
  assert.equal(w.due(), null);
});

test("a comment is looked at soon, and the work goes on", () => {
  let t = 5e6;
  const w = createWork({ now: () => t });
  w.sign(ev("reading")); t += 1000;
  w.sign({ type: "comments", id: "r1", change: "message" }); t += 1500;
  assert.deepEqual(w.take(), [{ id: "r1", since: 5e6, over: false }]);
  assert.deepEqual(w.take(), []);
  t += 45000;
  assert.equal(w.take()[0].over, true);
});

test("what is said: the answer, else what was changed; nothing for the person's own words, old ones, undone changes", () => {
  const now = Date.now(), list = (changes) => ({ now: at(now), changes }), said = (messages, kind = "chat") => ({ threads: [{ id: "c1", kind, messages }] });
  const since = now - 60000, change = { id: "x", at: at(now - 5000), agent, summary: "Costs table: 3 rows" };
  assert.deepEqual(newsOf({ since, over: true }, "Trip", list([change]), said([]), { now }), { title: "Claude is done with “Trip”", body: "Costs table: 3 rows" });
  assert.deepEqual(newsOf({ since, over: true }, "Trip", list([change]), said([{ author: agent, at: at(now - 1000), text: "Done,\n the table has 3 rows." }]), { now }), { title: "Claude answered on “Trip”", body: "Done, the table has 3 rows.", chat: true, thread: "c1" });
  assert.equal(newsOf({ since, over: false }, "Trip", list([change]), said([]), { now }), null, "still at work");
  assert.equal(newsOf({ since, over: true }, "Trip", list([{ ...change, undone: { by: null } }]), said([{ author: { kind: "user" }, at: at(now), text: "hi" }]), { now }), null);
  assert.equal(newsOf({ since, over: true }, "Trip", list([change]), said([]), { now, told: now - 2000 }), null, "told before");
  assert.equal(newsOf({ since, over: true }, "Trip", list([{ ...change, at: at(now - 120000) }]), null, { now }), null, "from before");
  // the server's clock is an hour ahead of this one
  const h = 3600000;
  assert.ok(newsOf({ since, over: true }, "Trip", { now: at(now + h), changes: [{ ...change, at: at(now + h - 5000) }] }, null, { now }));
  assert.equal(newsOf({ since, over: true }, "Trip", { now: at(now + h), changes: [{ ...change, at: at(now + h - 120000) }] }, null, { now }), null);
});

test("the browser is asked only when the row is picked, a no is respected, and turned off it says nothing", async () => {
  const kept = new Map(), asked = [], shown = [], said = [];
  class Notice { constructor(title, o) { shown.push([title, o.body]); } static permission = "default"; static answer = "denied"; static async requestPermission() { asked.push(1); return (Notice.permission = Notice.answer); } close() {} }
  const was = {}, set = (o) => { for (const [k, v] of Object.entries(o)) { was[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true }); } };
  const doc = { visibilityState: "visible", focus: true, hasFocus: () => doc.focus, addEventListener() {} };
  set({
    Notification: Notice, isSecureContext: true, document: doc, addEventListener() {}, matchMedia: () => ({ matches: false }), BroadcastChannel: undefined,
    navigator: { locks: { request: async () => {}, query: async () => ({ held: [] }) } },
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
    fetch: async (u) => ({ ok: true, json: async () => (u.endsWith("/agent") ? { now: at(Date.now()), changes: [{ id: "x", at: at(Date.now()), agent, summary: "3 rows" }] } : { threads: [] }) }),
  });
  try {
    const make = () => initNotices({ A: { id: "r1", title: "Trip", type: "doc" }, hosted: true, toast: (t) => said.push(t) });
    let n = make();
    assert.equal(asked.length, 0, "a page that opens asks nothing");
    assert.equal(n.item()[0].checked, false);
    await n.item()[0].onSelect();
    assert.deepEqual([asked.length, n.item()[0].checked, kept.size], [1, false, 0]);
    assert.match(said.at(-1), /blocks notices/);
    await n.item()[0].onSelect();
    assert.equal(asked.length, 1, "a browser that said no isn't asked again");
    Notice.permission = "default"; Notice.answer = "granted";
    n = make();
    await n.item()[0].onSelect();
    assert.equal(n.item()[0].checked, true);
    const done = async () => { n.sign(ev("wrote")); n.sign(ev("done")); await new Promise((r) => setTimeout(r, 1400)); };
    await done();
    assert.deepEqual(shown, [], "it is in front: the page says it itself");
    doc.focus = false;
    await done();
    assert.deepEqual(shown, [["Claude is done with “Trip”", "3 rows"]]);
    await n.item()[0].onSelect();
    assert.equal(n.item()[0].checked, false);
    await done();
    assert.equal(shown.length, 1);
    set({ matchMedia: () => ({ matches: true }) });
    assert.deepEqual(n.item(), [], "a phone's browser takes no notice from a page: no row");
  } finally { for (const [k, d] of Object.entries(was)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
});
