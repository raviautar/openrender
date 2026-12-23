// The renders open in a browser tab (viewer/tabs.js), as plain rules: without tabs a link followed takes the place of the
// render open, with tabs one he opens joins them in front; back puts a closed one back, a job's others come in around it
// in the order they were made, once; Cmd+click and what an agent starts go beside; closing the one in front goes to the
// next; what fits a row, the one in front always.
import test from "node:test";
import assert from "node:assert/strict";
import { land, beside, join, close, move, fit, lineOf, beingMade, MOST } from "../viewer/tabs.js";

const r = (id, more = {}) => ({ id, type: "doc", title: id.toUpperCase(), ...more });
const ids = (s) => s.list.map((t) => t.id).join(" ");

test("without tabs a link or Back replaces the one render open; with tabs, one he opens joins them in front, Back leaves them be", () => {
  let s = land(null, r("a"));
  s = land(s, r("z"), "navigate");
  assert.equal(ids(s), "z", "from one render to the next: still one, no row");
  s = land(s, r("y"), "back_forward");
  assert.equal(ids(s), "y");
  s = beside(s, [r("b"), r("c")]);
  assert.equal(ids(s), "y b c");
  const opened = land(s, r("x"), "navigate");
  assert.equal(ids(opened), "y x b c", "with tabs open: opened from home, it joins them after the one in front");
  assert.equal(opened.cur, "x", "and is in front");
  const out = land(s, r("w"), "back_forward");
  assert.equal(ids(out), "y b c", "Back to one that isn't among them doesn't make a tab");
  assert.equal(out.cur, "y");
  assert.equal(ids(land(out, r("w"), "reload")), "y b c", "nor a reload");
  s = land(out, r("b"), "navigate");
  assert.equal(s.cur, "b", "one of them: in front");
  assert.equal(ids(land(s, r("c"), "reload")), "y b c");
  assert.equal(land(s, r("b", { title: "Renamed" })).list[1].title, "Renamed");
});

test("a job's others come in around it as they were made, once; closed ones don't come back", () => {
  const job = "sjob", t = (id, m) => r(id, { session: job, createdAt: `2026-12-23T20:0${m}:00Z` });
  let s = beside(land(null, r("mine")), [t("sheet", 3)]);
  s = join(s, t("sheet", 3), [t("doc", 1), t("poster", 2), t("deck", 4)]);
  assert.equal(ids(s), "mine doc poster sheet deck");
  assert.ok(s.list.slice(1).every((x) => x.session === job));
  s = close(s, "poster").s;
  assert.equal(ids(join(s, t("sheet", 3), [t("doc", 1), t("poster", 2), t("deck", 4)])), "mine doc sheet deck", "once a job");
  // a server that gives no times: after it, in their order
  assert.equal(ids(join(land(null, r("b", { session: "s2" })), r("b", { session: "s2" }), [r("a"), r("c")])), "b a c");
  assert.equal(join(land(null, r("solo")), r("solo"), [r("z")]).list.length, 1, "made by a person: no job");
});

test("beside: next to the one in front, or after the last of its own job; never twice", () => {
  let s = beside(land(null, r("a")), [r("b")]);
  s = { ...s, cur: "a" };
  s = beside(s, [r("c")]);
  assert.equal(ids(s), "a c b", "Cmd+click: right beside the one in front");
  s = beside(s, [r("j1", { session: "s" })]);
  s = { ...s, cur: "a" };
  s = beside(s, [r("j2", { session: "s" }), r("b")]);
  assert.equal(ids(s), "a j1 j2 c b", "with its job");
  const many = beside(land(null, r("a")), Array.from({ length: MOST + 20 }, (_, i) => r(`n${i}`)));
  assert.equal(many.list.length, MOST);
  assert.ok(many.list.some((x) => x.id === "a"), "the one in front stays");
});

test("closing: the one in front goes to the next, else the one before; one behind goes quietly; moving", () => {
  const s = { ...beside(land(null, r("a")), [r("b"), r("c")]), cur: "b" };
  assert.equal(ids(s), "a b c");
  assert.deepEqual([ids(close(s, "b").s), close(s, "b").go.id], ["a c", "c"]);
  assert.deepEqual([ids(close({ ...s, cur: "c" }, "c").s), close({ ...s, cur: "c" }, "c").go.id], ["a b", "b"]);
  assert.equal(close(s, "a").go, null);
  assert.equal(close(land(null, r("a")), "a").go, null, "the last one: none to go to");
  assert.equal(ids(move(s, "c", 0)), "c a b");
  assert.equal(ids(move(s, "a", 9)), "b c a");
});

test("what fits a row: all, or as many as fit and 'N more', the one in front always shown", () => {
  const s = { ...beside(land(null, r("t0")), Array.from({ length: 99 }, (_, i) => r(`t${99 - i}`))), cur: "t0" };
  assert.equal(s.list.length, 100);
  const [few] = fit({ list: s.list.slice(0, 4), cur: "t0" }, 1400);
  assert.equal(few.length, 4);
  const [shown, rest] = fit(s, 1400);
  assert.equal(shown.length + rest.length, 100);
  assert.ok(shown.length >= 8 && shown.length <= 12, `${shown.length} shown in 1400 px`);
  const last = s.list.at(-1).id, [shown2] = fit({ ...s, cur: last }, 1400);
  assert.ok(shown2.includes(last), "the one in front, far down the list, is shown");
  assert.equal(shown2.length, shown.length);
});

test("the line's words, and whether a render is still being made", () => {
  assert.equal(lineOf([{ title: "Plan", agent: "Claude Code" }]), "Claude Code is making “Plan”");
  assert.equal(lineOf([{ title: "Plan", agent: "Codex" }, { title: "Poster", agent: "Codex" }, { title: "Deck" }]), "Codex is making “Deck” and 2 more");
  assert.equal(lineOf([{ title: "Plan" }]), "Your agent is making “Plan”");
  const now = Date.parse("2026-12-23T20:00:00Z");
  assert.equal(beingMade({ session: "s", createdAt: "2026-12-23T19:50:00Z" }, now), true);
  assert.equal(beingMade({ session: "s", createdAt: "2026-12-23T19:40:00Z" }, now), false, "made 20 minutes ago: done or given up");
  assert.equal(beingMade({ createdAt: "2026-12-23T19:59:00Z" }, now), false, "made by a person");
  assert.equal(beingMade({ session: "s", readOnly: true, createdAt: "2026-12-23T19:59:00Z" }, now), false);
});
