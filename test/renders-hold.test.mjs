// Your renders on the site at 300: the list holds still while he works in it, a renamed one keeps its place, and the
// list is split under days and months (site/app/(app)/renders/fresh.mjs, filter.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { keepPlaces, newsOf } from "../site/app/(app)/renders/fresh.mjs";
import { dayHeading, headingsOf, sortRenders, SORTS, timeOf } from "../site/app/(app)/renders/filter.mjs";

const r = (id, updatedAt, more = {}) => ({ id, type: "doc", title: id, updatedAt, ...more });

test("a renamed render keeps its times until a real change lets go", () => {
  const held = new Map([["b", { updatedAt: "2026-12-01T10:00:00Z", openedAt: null, at: Date.parse("2026-12-20T10:00:00Z") }]]);
  // the database moved its time on the new name: kept
  let out = keepPlaces([r("a", "2026-12-19T10:00:00Z"), r("b", "2026-12-20T10:00:01Z", { title: "New name" })], held);
  assert.equal(out[1].updatedAt, "2026-12-01T10:00:00Z");
  assert.equal(out[1].title, "New name");
  // an agent changed it a minute later: it goes where its new time puts it, and is held no more
  out = keepPlaces([r("b", "2026-12-20T10:01:00Z")], held);
  assert.equal(out[0].updatedAt, "2026-12-20T10:01:00Z");
  assert.equal(held.size, 0);
});

test("what the server has new, said as counts for the one button", () => {
  const list = [r("a", "1"), r("b", "1"), r("c", "1")];
  assert.deepEqual(newsOf(list, [r("n", "2"), r("a", "2"), r("b", "1")]), { added: 1, changed: 1, gone: 1 });
  assert.deepEqual(newsOf(list, [r("n", "2"), ...list], new Set(["n"])), { added: 0, changed: 0, gone: 0 }, "one this page just sent to the Trash doesn't count");
});

test("days and months a list goes under, in this computer's days, the week from Monday", () => {
  const now = new Date(2026, 11, 24, 15).getTime();   // Thursday 24 December
  const at = (y, m, d, h = 12) => new Date(y, m, d, h).toISOString();
  assert.equal(dayHeading(at(2026, 11, 24, 1), now), "Today");
  assert.equal(dayHeading(at(2026, 11, 23), now), "Yesterday");
  assert.equal(dayHeading(at(2026, 11, 21), now), "Earlier this week");     // Monday
  assert.equal(dayHeading(at(2026, 11, 20), now), "Last week");             // Sunday
  assert.equal(dayHeading(at(2026, 11, 14), now), "Last week");             // Monday a week back
  assert.equal(dayHeading(at(2026, 11, 3), now), "Earlier this month");
  assert.equal(dayHeading(at(2026, 10, 30), now), "November");
  assert.equal(dayHeading(at(2025, 10, 30), now), "November 2025");
  assert.equal(dayHeading(at(2026, 11, 25), now), "Today", "a clock a little ahead is today");
  // the server's page goes by UTC's days, as the browser's first look does, then by the browser's own
  const late = Date.parse("2026-12-24T23:40:00Z"), early = Date.parse("2026-12-25T03:43:00Z");
  assert.equal(dayHeading(new Date(late).toISOString(), early, true), "Yesterday");
  assert.equal(dayHeading(new Date(Date.parse("2026-12-25T00:10:00Z")).toISOString(), early, true), "Today");
  assert.equal(dayHeading(at(2026, 10, 30), now, true), "November");
  // three weeks back, by when it was made
  const items = sortRenders([r("x", at(2026, 11, 24), { createdAt: at(2026, 11, 2) }), r("y", at(2026, 11, 22), { createdAt: at(2026, 10, 5) }), r("p", at(2026, 9, 1), { pinned: true })], "made");
  assert.deepEqual(items.map((x) => x.id), ["p", "x", "y"]);
  assert.deepEqual(headingsOf(items, "made", now), ["Pinned", "Earlier this month", "November"]);
  assert.deepEqual(headingsOf(items, "name", now), [null, null, null]);
  assert.deepEqual(headingsOf(items, "made", now, true), [null, null, null], "none while words are searched");
  assert.equal(headingsOf([r("o", at(2026, 11, 24))], "opened", now)[0], "Never opened");
  assert.equal(SORTS.made, "Newest made");
  assert.equal(timeOf(r("t", "u", { createdAt: "c" }), "oldest"), "c");
});
