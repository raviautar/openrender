// Version history by seeded chance (version-sim.mjs), a few rows of steps per kind, here and on the hosted site's code.
// More of them: SEEDS=200 node test/run.mjs test/version-random.test.mjs, or test/version-sim.mjs by itself.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HOSTED, TYPES, play, world } from "./version-sim.mjs";

const SEEDS = Number(process.env.SEEDS || 3), FROM = Number(process.env.FROM || 1);
for (const hosted of [false, true]) test(`every version comes back as it was, and undoing a restore gives back what was there${hosted ? "; the hosted site, on two instances" : ""}`, async (t) => {
  for (const type of hosted ? HOSTED : TYPES) await t.test(type, async () => {
    const w = await world({ hosted });
    try { for (let seed = FROM; seed < FROM + SEEDS; seed++) assert.equal(await play(w, type, seed), null); } finally { await w.stop(); }
  });
});
