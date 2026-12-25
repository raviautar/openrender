// "What did I do on Tuesday": a day in the search words finds the renders made, changed or opened that day, the last
// first; with other words, those words in what was touched that day (lib/search.mjs dayIn, search).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { dayIn, openSearch } from "../lib/search.mjs";

const NOW = new Date(2026, 11, 24, 18, 0);       // a Thursday, this computer's time

test("dayIn: today, yesterday, a day's name (the last one before today), short names; none, or two days, is null", () => {
  assert.equal(dayIn("today", NOW).said, "today");
  assert.equal(dayIn("what did I do yesterday", NOW).said, "yesterday");
  const tue = dayIn("what did I do on Tuesday", NOW);
  assert.deepEqual([tue.key, tue.said, tue.rest], ["2026-12-22", "Tuesday, Dec 22", ""]);
  assert.equal(tue.to - tue.from, 86400000);
  assert.equal(dayIn("thu", NOW).key, "2026-12-17", "today's name is a week ago");
  assert.equal(dayIn("rye on tue", NOW).rest, "rye");
  assert.equal(dayIn("rye bread", NOW), null);
  assert.equal(dayIn("monday or tuesday", NOW), null);
});

test("dayIn: last week is Monday to Sunday before this week, this week is from Monday; \"week\" alone is just a word", () => {
  const last = dayIn("what did I do last week", NOW);
  assert.deepEqual([last.said, last.keys[0], last.keys.at(-1), last.keys.length, last.rest], ["last week", "2026-12-14", "2026-12-20", 7, ""]);
  assert.equal(last.from, +new Date(2026, 11, 14));
  assert.equal(last.to, +new Date(2026, 11, 21));
  const now = dayIn("rye this week", NOW);
  assert.deepEqual([now.said, now.keys, now.rest], ["this week", ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"], "rye"]);
  assert.equal(dayIn("week plan", NOW), null);
  assert.equal(dayIn("last week tuesday", NOW), null, "a week and a day: neither");
});

test("dayIn with the person's clock (offset as getTimezoneOffset) where this computer's isn't theirs", () => {
  const at = Date.UTC(2026, 11, 24, 2, 30);            // Thursday 02:30 UTC: still Wednesday evening in New York
  const ny = dayIn("yesterday", at, 300);
  assert.deepEqual([ny.key, ny.from, ny.to], ["2026-12-22", Date.UTC(2026, 11, 22, 5), Date.UTC(2026, 11, 23, 5)]);
  const tokyo = dayIn("tuesday", at, -540);           // 11:30 Thursday in Tokyo
  assert.deepEqual([tokyo.key, tokyo.said, tokyo.from], ["2026-12-22", "Tuesday, Dec 22", Date.UTC(2026, 11, 21, 15)]);
  assert.equal(dayIn("today", at, 0).key, "2026-12-24");
});

test("search: a day's renders, by changed, made or opened that day; with words, those words in them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-search-day-"));
  try {
    const at = (back, h = 10) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() - back, h, 14).toISOString();
    const items = [
      { id: "a1", type: "doc", title: "Weekend shift rota", updatedAt: at(2), createdAt: at(9), openedAt: at(2) },
      { id: "a2", type: "doc", title: "Flour supplier notes", updatedAt: at(0), createdAt: at(9), openedAt: at(0) },
      { id: "a3", type: "doc", title: "Shop sign ideas", updatedAt: at(5), createdAt: at(5), openedAt: at(5) },
      { id: "a4", type: "doc", title: "Tuesday stand-up", updatedAt: at(8), createdAt: at(8), openedAt: at(8) },
    ];
    // a2 was changed today, and opened two days ago (the activity of that day says so)
    fs.mkdirSync(path.join(dir, "activity"));
    const two = new Date(at(2)), key = `${two.getFullYear()}-${String(two.getMonth() + 1).padStart(2, "0")}-${String(two.getDate()).padStart(2, "0")}`;
    fs.writeFileSync(path.join(dir, "activity", "a2.json"), JSON.stringify({ views: 1, days: { [key]: 1 } }));
    const store = { list: () => items, rootOf: () => { throw new Error("no folder"); }, get: () => ({}), artifactsDir: path.join(dir, "artifacts") };
    const s = openSearch({ store, dataDir: dir });
    const name = new Date(at(2)).toLocaleDateString("en-US", { weekday: "long" }).toLowerCase();
    items.push({ id: "a5", type: "doc", title: `Ask about ${name} delivery`, updatedAt: at(6), createdAt: at(6), openedAt: at(6) });
    const r = await s.search(`what did I do on ${name}`);
    assert.equal(r.day.split(",")[0].toLowerCase(), name);
    assert.deepEqual(r.results.map((x) => x.title), ["Weekend shift rota", "Flour supplier notes"], "changed that day, and opened that day");
    assert.ok(r.results.every((x) => x.day));
    const named = await s.search("tuesday");
    assert.ok(named.results.some((x) => x.title === "Tuesday stand-up"), "a name with the day's word is still found");
    const none = await s.search(`sign ${name}`);
    assert.deepEqual([none.total, none.day.split(",")[0].toLowerCase()], [0, name], "words not in that day's renders: nothing, and the day said");
    // the day's name only a word: "Saturday delivery" in a comment, nothing from that day has it, so the words as typed
    const said = await s.search(`${name} delivery`);
    assert.deepEqual([said.results.map((x) => x.title), said.day], [[`Ask about ${name} delivery`], undefined], "a day's word that is just a word: found anywhere, no day said");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("search: a name with a day's word in it is still found when something of that day has the other words", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-search-day-name-"));
  try {
    const at = (back, h = 12) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() - back, h).toISOString();
    const name = new Date(at(3)).toLocaleDateString("en-US", { weekday: "long" });
    const items = [
      { id: "x1", type: "doc", title: `${name} delivery plan`, updatedAt: at(40), createdAt: at(40), openedAt: at(40) },
      { id: "y1", type: "doc", title: "Van delivery notes", updatedAt: at(3), createdAt: at(40), openedAt: at(40) },
    ];
    const store = { list: () => items, rootOf: () => { throw new Error("no folder"); }, get: () => ({}), artifactsDir: path.join(dir, "artifacts") };
    const r = await openSearch({ store, dataDir: dir }).search(`${name} delivery`);
    assert.deepEqual(r.results.map((x) => x.id), ["x1", "y1"], "the one called that, then that day's");
    assert.deepEqual([r.day.split(",")[0], r.named], [name, 1]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("search: a render called what was typed comes first, however much was made that day", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-search-day-many-"));
  try {
    const at = (back, h = 12) => new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() - back, h).toISOString();
    const name = new Date(at(3)).toLocaleDateString("en-US", { weekday: "long" }), doc = (id, title, back) => ({ id, type: "doc", title, updatedAt: at(back), createdAt: at(back), openedAt: at(back) });
    const items = [doc("m0", `${name} menu`, 40), doc("d0", name, 41), doc("r0", `Rota for ${name}`, 42), ...Array.from({ length: 60 }, (_, i) => doc(`n${i}`, `Menu notes ${i}`, 3))];
    const store = { list: () => items, rootOf: () => { throw new Error("no folder"); }, get: () => ({}), artifactsDir: path.join(dir, "artifacts") }, s = openSearch({ store, dataDir: dir });
    const menu = await s.search(`${name.toLowerCase()} menu`);
    assert.deepEqual([menu.results[0].id, menu.named, menu.total], ["m0", 1, 61]);
    const day = await s.search(name.toLowerCase(), { limit: 100 });
    assert.deepEqual([day.results[0].id, day.named, day.total, day.results[1].day, day.results.slice(-2).map((x) => x.id)], ["d0", 1, 63, day.day, ["m0", "r0"]], "the day itself: the one called just that, that day's, then names with the word in them");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
