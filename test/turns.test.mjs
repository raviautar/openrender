// The browsers exports start (lib/cdp.mjs inTurn): three at a time, whatever asks, in the order they came.
import { test } from "node:test";
import assert from "node:assert/strict";
import { inTurn } from "../lib/cdp.mjs";

test("three at a time, in order, also after one that fails", async () => {
  let now = 0, most = 0;
  const began = [];
  const jobs = Array.from({ length: 20 }, (_, i) => inTurn(async () => {
    began.push(i);
    most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 1 + (i * 7) % 5));
    now--;
    if (i % 4 === 0) throw new Error("no");
    return i;
  }));
  const all = await Promise.allSettled(jobs);
  assert.equal(most, 3);
  assert.deepEqual(began, Array.from({ length: 20 }, (_, i) => i));
  assert.equal(all.filter((r) => r.status === "rejected").length, 5);
  assert.equal(await inTurn(async () => "after"), "after");
});
