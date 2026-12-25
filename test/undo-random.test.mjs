// Undo and Redo after any row of steps, by seeded chance (undo-sim.mjs): each gives back exactly what was there.
//   SEEDS=5000 FROM=1 node --test test/undo-random.test.mjs       more of them
import test from "node:test";
import assert from "node:assert/strict";
import { KINDS, difference, play, scriptOf, shorten } from "./undo-sim.mjs";

const SEEDS = Number(process.env.SEEDS) || 150, FROM = Number(process.env.FROM) || 1;
for (const kind of Object.keys(KINDS)) test(`${kind}: Undo gives back exactly what was there, Redo what it became`, () => {
  for (let seed = FROM; seed < FROM + SEEDS; seed++) {
    const script = scriptOf(kind, seed);
    if (!play(kind, script)) continue;
    const l = shorten(kind, script), f = play(kind, l);
    assert.fail(`node test/undo-sim.mjs ${kind} ${seed}: ${f.why}\n${JSON.stringify(l)}\n${difference(f.was, f.is).join("\n")}`);
  }
});
