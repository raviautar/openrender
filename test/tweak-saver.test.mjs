// What the person turns a design's tweaks to (viewer/tweaks.js): kept through a server that is away, and sent when the
// page goes.
import test from "node:test";
import assert from "node:assert/strict";
import { tweakSaver } from "../viewer/tweaks.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function world() {
  const w = { values: {}, sent: [], said: [], net: "up" };
  globalThis.fetch = async (url, o) => {
    if (w.net === "down") throw new TypeError("fetch failed");
    if (w.net === "broken") return new Response("{}", { status: 503 });
    const b = JSON.parse(o.body);
    w.sent.push({ ...b, keepalive: !!o.keepalive });
    if (w.net === "no") return new Response(JSON.stringify({ error: "no tweak x" }), { status: 400 });
    if (b.reset) w.values = {};
    Object.assign(w.values, b.values);
    return new Response("{}");
  };
  w.saver = tweakSaver({ url: "/t", client: "c", say: (m) => w.said.push(m), wait: 5, again: 10 });
  return w;
}

test("a value turned while the server is away is saved when it is back, the newest of each, and it is said once", async () => {
  const w = world();
  w.net = "down";
  w.saver.save({ values: { accent: "#111111" } });
  await sleep(40);
  w.net = "broken";
  w.saver.save({ values: { accent: "#222222", radius: 4 } });
  await sleep(40);
  w.net = "up";
  await sleep(40);
  assert.deepEqual(w.values, { accent: "#222222", radius: 4 });
  assert.equal(w.said.length, 1);
  w.net = "no";
  w.saver.save({ values: { x: 1 } });
  await sleep(40);
  assert.deepEqual([w.said.length, w.sent.length], [2, 2]);       // refused: said, and not tried again
});

test("a request that gets no answer is given up, and what was turned meanwhile goes in", async () => {
  const w = world(), answers = fetch;
  let n = 0;
  globalThis.fetch = (url, o) => (n++ ? answers(url, o) : new Promise((_, no) => o.signal?.addEventListener("abort", () => no(new Error("timeout")))));
  w.saver = tweakSaver({ url: "/t", client: "c", say: (m) => w.said.push(m), wait: 5, again: 10, patience: 60 });
  w.saver.save({ values: { radius: 1 } });
  await sleep(20);
  w.saver.save({ values: { radius: 2, accent: "#444444" } });
  const alive = setTimeout(() => {}, 5000);
  for (let i = 0; i < 200 && !w.sent.length; i++) await sleep(10);
  clearTimeout(alive);
  assert.deepEqual(w.values, { radius: 2, accent: "#444444" });
});

test("the last turn before the page goes is sent with it, after a Reset too", async () => {
  const w = world();
  w.values = { radius: 9 };
  w.saver.save({ reset: true });
  w.saver.save({ values: { accent: "#333333" } });
  w.saver.leave();
  assert.deepEqual(w.values, { accent: "#333333" });
  assert.equal(w.sent[0].keepalive, true);
});
