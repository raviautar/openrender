// Turns many people share (lib/turns.mjs): so many at once, the next one for whoever waited and had one longest ago, a wait
// that ends by itself with a sentence. Made-up names.
import test from "node:test";
import assert from "node:assert/strict";
import { turns } from "../lib/turns.mjs";

const soon = () => new Promise((r) => setTimeout(r, 5));
const line = (more = {}) => turns({ all: 2, mine: 2, allWaiting: 6, mineWaiting: 4, wait: 60000, full: "Too many.", late: "Too slow.", ...more });

test("the turns go round by person: one who asked for six doesn't go before one who asked for one after them", async () => {
  const L = line({ mineWaiting: 6 }), ann = {}, bob = {}, cy = {}, had = [], ends = [];
  const ask = (who, name) => L.take(who).then((end) => { had.push(name); ends.push(end); });
  for (let i = 1; i <= 5; i++) ask(ann, `ann${i}`);
  ask(bob, "bob1"); ask(bob, "bob2"); ask(cy, "cy1");
  await soon(); assert.deepEqual(had, ["ann1", "ann2"]);
  for (let i = 0; i < 6; i++) { ends[i](); ends[i](); await soon(); }      // (ending one twice gives one turn)
  assert.deepEqual(had, ["ann1", "ann2", "bob1", "cy1", "ann3", "bob2", "ann4", "ann5"]);
});

test("a wait ends by itself and says so; its place is free, and what comes later has its turn", async () => {
  const L = line({ wait: 40 }), ann = {}, bob = {}, ends = [await L.take(ann), await L.take(ann)], t0 = Date.now();
  await assert.rejects(L.take(bob), (e) => e.message === "Too slow." && e.status === 429 && e.turn === "late");
  assert.ok(Date.now() - t0 < 1000);
  ends[0]();
  const end = await L.take(bob); end(); ends[1]();
  await Promise.all([L.take(ann), L.take(bob)]);
});

test("one too many is refused at once: of one person's, and of everybody's; one person's many leave room for others", async () => {
  const L = line({ wait: 300 }), ann = {}, bob = {}, cy = {}, no = { message: "Too many.", status: 429, turn: "full" };
  await L.take(ann); await L.take(ann);
  for (let i = 0; i < 4; i++) L.take(ann).catch(() => {});
  await assert.rejects(L.take(ann), no);
  L.take(bob).catch(() => {}); L.take(cy).catch(() => {});
  await assert.rejects(L.take(bob), no);
});

test("work that fails gives its turn back", async () => {
  const L = line({ all: 1, mine: 1 }), ann = {};
  await assert.rejects(L.run(ann, async () => { throw new Error("no"); }), /no/);
  assert.equal(await L.run(ann, async () => 3), 3);
});
