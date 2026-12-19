// An agent never takes a person's work away without a word: every way to write over, empty or delete something, run while
// the person changed that very thing, something beside it, or took out what the agent's write would put back
// (test/over-cases.mjs), by an agent that read it before, never, or only another part, and beside a second agent.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { CASES, runCase } from "./over-cases.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

// Every case with the agent that read it, as its table row; the other states of its read by turns, so a run stays short.
// ALL=1 runs each with each.
const OTHER = ["unread", "other", "cut"];
for (const kind of new Set(CASES.map((c) => c.kind))) {
  test(`${kind}: what a person changed is kept, or the agent is told`, async () => {
    const lost = [];
    for (const [i, c] of CASES.filter((x) => x.kind === kind).entries()) {
      const runs = [["same", "stale"], ["beside", "stale"], ...(c.gone ? [["gone", "stale"]] : []), ...OTHER.filter((_, k) => process.env.ALL || k === i % OTHER.length).map((m) => ["same", m])];
      for (const [change, mode] of runs) { const r = await runCase(S, c, change, mode); if (r.out === "LOST") lost.push(`${c.tool}, ${c.what}: ${change}, ${mode}: ${r.said.slice(0, 160)}`); }
    }
    assert.deepEqual(lost, []);
  });
}
