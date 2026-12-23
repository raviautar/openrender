// Rehearsing in the presenter window (viewer/rehearse.js): what a slide's notes say it takes, the talk's length shared out
// over the rest, the time going to the slide that is shown, and runs kept so the next shows where the last ran over.

import { test } from "node:test";
import assert from "node:assert/strict";
import { aimOf, plan, fmt, overBy, rehearsal, keep, lastRuns, savedLength, overruns } from "../viewer/rehearse.js";

test("a slide's aim is the time its notes start with, not a time further on in them", () => {
  assert.equal(aimOf("[About 1 minute]\n\nGood evening."), 60000);
  assert.equal(aimOf("[About 1 minute 15 seconds] Let me start"), 75000);
  assert.equal(aimOf("(2 min) The plan"), 120000);
  assert.equal(aimOf("About 90 seconds.\nThe shed"), 90000);
  assert.equal(aimOf("It takes 2 minutes to park"), null);
  assert.equal(aimOf("[note] 3 min"), null);
  assert.equal(aimOf(""), null);
});

test("the talk's length is shared out over the slides whose notes say nothing; with no length, the notes' sum is it", () => {
  const slides = [{ id: "a", notes: "[About 1 minute]" }, { id: "b", notes: "" }, { id: "c" }];
  assert.deepEqual(plan(slides, 600000), { aims: { a: 60000, b: 270000, c: 270000 }, total: 600000 });
  assert.deepEqual(plan(slides), { aims: { a: 60000, b: null, c: null }, total: null });
  assert.deepEqual(plan([{ id: "a", notes: "[About 1 minute]" }, { id: "b", notes: "(2 min)" }]).total, 180000);
});

test("time goes to the slide that is shown, back and forth; over is said past a little slack", () => {
  let t = 1000;
  const r = rehearsal({ now: () => t, length: 120000 });
  r.at("a"); t += 50000; r.at("b"); t += 20000; r.at("a"); t += 30000;
  assert.equal(r.spent("a"), 80000);
  assert.equal(r.total(), 100000);
  assert.deepEqual(r.run(), { at: 1000, length: 120000, slides: { a: 80000, b: 20000 }, total: 100000 });
  assert.equal(overBy(80000, 60000), "20 s over");
  assert.equal(overBy(63000, 60000), "on time");
  assert.equal(overBy(30000, 60000), "");
  assert.equal(overBy(200000, 60000), "2:20 over");
  assert.deepEqual(overruns(r.run(), { a: 60000, b: 60000 }, ["a", "b"]).map((x) => [x.id, x.n, x.over]), [["a", 1, 20000]]);
  assert.equal(fmt(75000), "1:15");
  assert.equal(fmt(3725000), "1:02:05");
});

test("runs are kept per deck, newest first, five at most, with the talk's length", () => {
  const m = new Map(), store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  for (let i = 1; i <= 7; i++) keep(store, "D", { at: i, length: 600000, slides: { a: i * 1000 }, total: i * 1000 });
  keep(store, "D", { at: 7, length: 540000, slides: { a: 9000 }, total: 9000 });     // the same run saved again
  assert.deepEqual(lastRuns(store, "D").map((r) => r.at), [7, 6, 5, 4, 3]);
  assert.equal(lastRuns(store, "D")[0].total, 9000);
  assert.equal(savedLength(store, "D"), 540000);
  assert.deepEqual(lastRuns(store, "other"), []);
});
