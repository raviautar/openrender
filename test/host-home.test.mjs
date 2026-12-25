// Your renders on the hosted site: search inside renders, what the site refuses (folders, the archive), what a copy is
// based on, and the page's own filter, sort and snippet logic. The database is a small in-memory stand-in for the parts
// of the Supabase client that host.mjs calls; supabase/tests run the real one.

import test from "node:test";
import assert from "node:assert/strict";
import { hosted as setup } from "./fake-supabase.mjs";
import * as F from "../site/app/(app)/renders/filter.mjs";

const ids = (r) => r.results.map((x) => x.id);
const marked = (h) => h.marks.map(([a, b]) => h.text.slice(a, b));

// ---------- search

test("hosted search: the words around a match, as plain text, with where it is and a link there", async (t) => {
  const ann = setup(t).person("ann");
  const id = await ann.doc("Trip", "# Trip\n\nWe take the **night train** to Lisbon & stay <b>a week</b>.");
  const r = await ann.find("lisbon");
  assert.equal(r.q, "lisbon");
  assert.equal(r.total, 1);
  const [x] = r.results;
  assert.equal(x.id, id);
  assert.equal(x.type, "doc");
  assert.equal(x.title, "Trip");
  assert.equal(x.url, `/a/${id}`);
  assert.equal(x.pinned, false);
  assert.ok(x.updatedAt && "openedAt" in x);
  assert.ok(!("rank" in x) && !("unread" in r));
  assert.deepEqual(x.titleMarks, []);
  assert.equal(x.hits.length, 1);
  assert.equal(x.hits[0].kind, "text");
  assert.deepEqual(marked(x.hits[0]), ["Lisbon"]);
  assert.match(x.hits[0].text, /We take the night train to Lisbon/);
  assert.doesNotMatch(x.hits[0].text, /\*\*/);
  assert.ok(x.hits[0].url.startsWith(`/a/${id}?find=Lisbon`), x.hits[0].url);
});

test("hosted search: a design's words are found, its markup isn't", async (t) => {
  const ann = setup(t).person("ann");
  const { id } = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Shop" })).body;
  const ops = await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "note.add", note: { text: "Bigger checkout button", x: 0, y: 0, w: 200, h: 200 } }] });
  assert.ok(ops.status < 300, JSON.stringify(ops.body));
  const r = await ann.find("checkout");
  assert.deepEqual(ids(r), [id]);
  assert.equal(r.results[0].hits[0].text, "Bigger checkout button");
  for (const q of ["createdAt", "artifact.json", "<div", "fill"]) assert.equal((await ann.find(q)).total, 0, q);
});

test("hosted search: a render is found by the line its agent said it is about", async (t) => {
  const ann = setup(t).person("ann");
  const { id } = (await ann.call("POST", "/api/artifacts", { type: "design", title: "De Groene Hoek", about: "The allotment club's app" }, undefined, { "x-openrender-made-in": "s0123456789ab" })).body;
  const r = await ann.find("allotment");
  assert.deepEqual(ids(r), [id]);
  assert.equal(r.results[0].hits[0].where, "What it is about");
});

test("hosted search: a design is found by the colour it shows, kept on its card at each save, and only the owner's", async (t) => {
  const w = setup(t), ann = w.person("ann"), bob = w.person("bob");
  const { id } = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Tide" })).body;
  const ops = await ann.call("PUT", `/api/artifacts/${id}/files/project/tide.html`, Buffer.from('<html><body style="background:#1d4ed8;color:#1e40af"><h1 style="color:#2563eb">Tide</h1></body></html>'));
  assert.ok(ops.status < 300, JSON.stringify(ops.body));
  const { id: doc } = (await ann.call("POST", "/api/artifacts", { type: "doc", title: "Notes" })).body;
  const card = w.db.rows.find((r) => r.id === id).card;
  assert.match(card.colours || "", /blue/i, JSON.stringify(card));
  const r = await ann.find("blue");
  assert.deepEqual(ids(r), [id], "the design, and not a doc");
  assert.equal(r.results[0].hits[0].where, "Colours");
  assert.deepEqual(ids(await ann.find("blue tide")), [id], "a colour and a word of its name");
  assert.equal((await bob.find("blue")).total, 0, "nobody else's");
  assert.ok(doc);
});

test("hosted search: a word that is a colour's name too is still shown where it stands in the render", async (t) => {
  const ann = setup(t).person("ann");
  const make = async (title, text) => {
    const { id } = (await ann.call("POST", "/api/artifacts", { type: "design", title })).body;
    const file = await ann.call("PUT", `/api/artifacts/${id}/files/project/menu.html`, Buffer.from('<html><body style="background:#ff7f6b"><h1 style="color:#ff6f5e">Tarts</h1></body></html>'));
    const note = await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "note.add", note: { text, x: 0, y: 0, w: 200, h: 200 } }] });
    assert.ok(file.status < 300 && note.status < 300, JSON.stringify([file.body, note.body]));
    return id;
  };
  const menu = await make("Menu", "Peach tart with cream"), sign = await make("Sign", "Open from nine");
  const r = await ann.find("peach");
  assert.deepEqual(ids(r).sort(), [menu, sign].sort(), "the one that says it, and the one in that colour");
  const hits = (id) => r.results.find((x) => x.id === id).hits.map((h) => `${h.where}: ${h.text}`).join(" | ");
  assert.match(hits(menu), /Peach tart/, hits(menu));
  assert.match(hits(sign), /^Colours: /);
});

test("hosted search: a comment is its own kind and links to itself", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  const id = await ann.doc("Plan", "# Plan\n\nShip the pricing page.");
  const row = db.rows.find((r) => r.id === id);
  row.content.files["comments.json"] = JSON.stringify({ threads: [
    { id: "c1", messages: [{ author: { name: "Bo" }, text: "Is the pricing final?" }] },
    { id: "c2", kind: "chat", messages: [{ author: { name: "Ann" }, text: "make the pricing shorter" }] },
  ] });
  row.rev++;
  const { hits } = (await ann.find("pricing")).results[0];
  assert.deepEqual(hits.map((h) => h.kind).sort(), ["chat", "comment", "text"]);
  const c = hits.find((h) => h.kind === "comment");
  assert.equal(c.where, "Bo");
  assert.equal(c.url, `/a/${id}#comment-c1`);
  assert.deepEqual(marked(c), ["pricing"]);
});

test("hosted search: every word counts, wherever it is: title, type name or inside", async (t) => {
  const ann = setup(t).person("ann");
  const a = await ann.doc("Winter launch", "# Winter launch\n\nThe budget is tight.");
  const b = await ann.doc("Budget", "# Budget\n\nNothing about the season.");
  const c = await ann.doc("Café list", "# Café list\n\nWhere the résumé is kept.");
  assert.deepEqual(ids(await ann.find("budget winter")), [a], "one word in the title, one inside");
  assert.deepEqual(ids(await ann.find("document tight")), [a], "a type by what people call it");
  assert.deepEqual(ids(await ann.find("budget")), [b, a], "the name first, then what's inside");
  assert.deepEqual((await ann.find("budget")).results[0].titleMarks, [[0, 6]]);
  assert.deepEqual(ids(await ann.find("cafe kept")), [c], "accents aside in a title");
  assert.deepEqual(ids(await ann.find("résumé")), [c]);
  assert.deepEqual(ids(await ann.find("nothing tight")), [], "not one word here and the other there");
  assert.deepEqual(await ann.find("  "), { q: "", total: 0, results: [] });
});

test("hosted search: % and _ are just characters, quotes and & don't hide a word", async (t) => {
  const ann = setup(t).person("ann");
  const a = await ann.doc("One", "# One\n\nGrew 100% in R&D, they said \"wow\".");
  const b = await ann.doc("Two", "# Two\n\nA snake_case name and 1000 others.");
  assert.deepEqual(ids(await ann.find("100%")), [a]);
  assert.deepEqual(ids(await ann.find("%")), [a]);
  assert.deepEqual(ids(await ann.find("snake_case")), [b]);
  assert.deepEqual(ids(await ann.find("snakeXcase")), []);
  assert.deepEqual(ids(await ann.find("r&d")), [a]);
  assert.deepEqual(ids(await ann.find('"wow"')), [a]);
  assert.deepEqual(ids(await ann.find('"1000 others"')), [b]);
  assert.deepEqual(ids(await ann.find('"others 1000"')), []);
  assert.deepEqual(ids(await ann.find("wo*w")), []);
});

test("hosted search: a sheet's number as it shows, not as it's typed", async (t) => {
  const ann = setup(t).person("ann");
  const { id } = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Sums" })).body;
  const ops = await ann.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Total", "=40+2"]] }] });
  assert.ok(ops.status < 300, JSON.stringify(ops.body));
  const r = await ann.find("42");
  assert.deepEqual(ids(r), [id]);
  assert.match(r.results[0].hits[0].where, /B1/);
});

test("hosted search: the trash is left out, other people's are never in it, types and limit narrow it", async (t) => {
  const { person } = setup(t), ann = person("ann"), bo = person("bo");
  const a = await ann.doc("A", "# A\n\nzebra");
  const b = await ann.doc("B", "# B\n\nzebra");
  const s = (await ann.call("POST", "/api/artifacts", { type: "slides", title: "Zebra deck" })).body.id;
  await bo.doc("Bo's", "# Bo's\n\nzebra");
  assert.deepEqual(ids(await ann.find("zebra")), [s, b, a]);
  assert.deepEqual(ids(await ann.find("zebra", "&type=doc")), [b, a]);
  assert.deepEqual(ids(await ann.find("zebra", "&type=deck,sheet")), [s], "a type's other name works as on the laptop");
  const one = await ann.find("zebra", "&limit=1");
  assert.equal(one.total, 3);
  assert.deepEqual(ids(one), [s]);
  await ann.call("DELETE", `/api/artifacts/${b}`);
  assert.deepEqual(ids(await ann.find("zebra", "&type=doc")), [a]);
  assert.equal((await ann.call("POST", "/api/search?q=zebra")).status, 405);
});

test("hosted search: a day in the words (yesterday, a day's name, last week) on the person's clock, as on the laptop", async (t) => {
  const { person, row } = setup(t), ann = person("ann");
  const a = await ann.doc("Weekend shift rota", "# Weekend shift rota\n\nrye loaves");
  const b = await ann.doc("Flour supplier notes", "# Flour supplier notes\n\nrye flour");
  const c = await ann.doc("Shop sign ideas", "# Shop sign ideas\n\nblue sign");
  const d = await ann.doc("Yesterday's list", "# Yesterday's list\n\nnothing");
  // the person is in Tokyo (UTC+9: getTimezoneOffset -540); their days are UTC days moved 9 hours
  const tz = -540, local = new Date(Date.now() + 9 * 3600000);
  const at = (back, h) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back, h) - 9 * 3600000).toISOString();
  const key = (back) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - back)).toISOString().slice(0, 10);
  const old = at(40, 12);
  for (const id of [a, b, c, d]) Object.assign(row(id), { created_at: old, updated_at: old, opened_at: null, activity: null });
  Object.assign(row(a), { updated_at: at(1, 1) });                    // changed yesterday at 01:00 their time (still the day before in UTC)
  Object.assign(row(b), { activity: { views: 1, days: { [key(1)]: 1 } } });   // opened yesterday
  Object.assign(row(c), { created_at: at(1, 23) });                   // made yesterday at 23:00
  const y = await ann.find("what did I do yesterday", `&tz=${tz}`);
  assert.equal(y.day, "yesterday");
  assert.deepEqual(new Set(ids(y).slice(0, 3)), new Set([a, b, c]));
  assert.ok(y.results.slice(0, 3).every((x) => x.day === "yesterday"));
  assert.equal(y.total, 3);
  const yw = await ann.find("yesterday", `&tz=${tz}`);
  assert.deepEqual(ids(yw).slice(3), [d], "then a name with the word itself");
  // a month nothing is of, but words have it ("april" in a list of months): found by the word, and no month said over it
  const month = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 6, 15)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const e = await ann.doc("Harvest plan", `# Harvest plan\n\nBeans in ${month}`);
  Object.assign(row(e), { created_at: at(5, 12), updated_at: at(5, 12), opened_at: null, activity: null });
  const word = await ann.find(month.toLowerCase(), `&tz=${tz}`);
  assert.deepEqual([ids(word), word.day], [[e], undefined]);
  // Your renders sorts by when changed; the day's stay first all the same, the name changed since after them
  Object.assign(row(d), { updated_at: new Date().toISOString() });
  const list = F.sortRenders([a, b, c, d].map((id) => ({ id, title: "", updatedAt: row(id).updated_at, createdAt: row(id).created_at, pinned: false })), "recent");
  assert.equal(list[0].id, d, "by date alone, the name made today would come first");
  const hits = new Map(yw.results.map((x) => [x.id, x]));
  assert.deepEqual(F.dayFirst(list, hits).map((r) => r.id).slice(3), [d], "the day's first");
  const rye2 = await ann.find("rye yesterday", `&tz=${tz}`);
  assert.ok(rye2.results.every((x) => x.then), "with other words, the day's are marked too");
  const name = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - 1)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const named = await ann.find(name.toLowerCase(), `&tz=${tz}`);
  assert.equal(named.day, "yesterday", "yesterday's name is said as yesterday");
  assert.deepEqual(new Set(ids(named)), new Set([a, b, c]));
  const rye = await ann.find("rye yesterday", `&tz=${tz}`);
  assert.deepEqual([new Set(ids(rye)), rye.day], [new Set([a, b]), "yesterday"], "with other words: those words in that day's renders");
  assert.equal(rye.results.find((x) => x.id === a).hits[0].marks.length, 1);
  const blue = await ann.find("blue yesterday", `&tz=${tz}`);
  assert.deepEqual(ids(blue), [c]);
  const none = await ann.find("sign yesterday", `&tz=${tz}`);
  assert.deepEqual(ids(none), [c]);
  // a render called what was typed comes before that day's, in the answer and in the page's own order
  Object.assign(row(c), { title: "Rye yesterday and today" });
  Object.assign(row(c), { updated_at: old, created_at: old });
  const called = await ann.find("rye yesterday", `&tz=${tz}`);
  assert.deepEqual([ids(called)[0], called.named, new Set(ids(called).slice(1))], [c, 1, new Set([a, b])]);
  assert.equal(F.dayFirst([a, b, c].map((id) => ({ id })), new Map(called.results.map((x) => [x.id, x])))[0].id, c);
  Object.assign(row(c), { title: "Shop sign ideas" });
  // a day's word that's only a word: nothing from that day has the rest, so the words as typed, anywhere, no day said
  Object.assign(row(c), { created_at: old });
  const anywhere = await ann.find("blue yesterday", `&tz=${tz}`);
  assert.deepEqual([anywhere.total, anywhere.day], [0, "yesterday"], "nothing then, nothing anywhere: the day still said");
  const week = await ann.find("last week", `&tz=${tz}`);
  assert.equal(week.day, "last week");
  // without tz: UTC's days. The bad one is left out, not an error.
  assert.equal((await ann.call("GET", `/api/search?q=today&tz=abc`)).status, 200);
});

test("hosted search: a name with a day's word in it is still found when something of that day has the other words", async (t) => {
  const { person, row } = setup(t), ann = person("ann");
  const d = new Date(Date.now() - 3 * 86400000), name = d.toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  const plan = await ann.doc(`${name} delivery plan`, `# ${name} delivery plan\n\nroutes`);
  const van = await ann.doc("Van notes", "# Van notes\n\nthe delivery van needs tyres");
  const old = new Date(Date.now() - 40 * 86400000).toISOString();
  Object.assign(row(plan), { created_at: old, updated_at: old, opened_at: null, activity: null });
  Object.assign(row(van), { created_at: old, updated_at: new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)).toISOString(), opened_at: null, activity: null });
  const r = await ann.find(`${name} delivery`, "&tz=0");
  assert.deepEqual([ids(r), r.day.split(",")[0], r.total], [[plan, van], name, 2], "the one called that, then that day's");
});

test("hosted search: weeks back and months on the person's clock; a day with words reads the list of renders once", async (t) => {
  const { db, person, row } = setup(t), ann = person("ann");
  const a = await ann.doc("Rye price list", "# Rye price list\n\nrye loaves");
  const b = await ann.doc("Window display", "# Window display\n\nholly");
  const c = await ann.doc("Monday rye plan", "# Monday rye plan\n\nrye");
  const today = new Date(), sinceMonday = (today.getUTCDay() + 6) % 7;
  const at = (back) => new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - back, 12)).toISOString();
  const old = at(400);
  for (const id of [a, b, c]) Object.assign(row(id), { created_at: old, updated_at: old, opened_at: null, activity: null });
  Object.assign(row(a), { created_at: at(sinceMonday + 18) });                 // made three weeks ago
  Object.assign(row(b), { opened_at: at(sinceMonday + 16) });                  // opened three weeks ago
  const w = await ann.find("3 weeks ago", "&tz=0");
  assert.deepEqual([new Set(ids(w)), w.day], [new Set([a, b]), "3 weeks ago"]);
  assert.ok(w.results.every((x) => x.then));
  const lists = () => db.calls.filter((x) => x.cols?.startsWith("id, rev, kind, title, pinned, updated_at, opened_at")).length;
  const before = lists();
  const rye = await ann.find("rye three weeks ago", "&tz=0");
  assert.deepEqual([ids(rye), rye.day, rye.total], [[a], "3 weeks ago", 1], "the words in that week's renders");
  assert.equal(lists() - before, 1, "one pass over the renders, not one for that week's and one for all");
  // "monday rye": the one named so first (search's rule), then rye in Monday's renders
  const name = new Date(at(sinceMonday + 18)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  Object.assign(row(a), { created_at: old, updated_at: at(((today.getUTCDay() - new Date(at(sinceMonday + 18)).getUTCDay() + 7) % 7) || 7) });
  Object.assign(row(c), { title: `${name} rye plan` });
  const both = await ann.find(`${name} rye`, "&tz=0");
  assert.deepEqual([ids(both), both.results.map((x) => !!x.then), both.total, both.named], [[c, a], [false, true], 2, 1], "the name as typed first, then that day's");
  const month = new Date(at(sinceMonday + 18)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  Object.assign(row(a), { created_at: at(sinceMonday + 18) });
  const m = await ann.find(`in ${month.toLowerCase()}`, "&tz=0");
  assert.ok(ids(m).includes(a) && m.day.startsWith(month), m.day);
});

test("hosted search: a search the page dropped stops, and reads no render", async (t) => {
  const { db, person, host } = setup(t), ann = person("ann");
  await ann.doc("Notes", "# Notes\n\nzebra crossing");
  const reads = () => db.calls.filter((c) => c.cols === "id, files:content->files").length;
  const ask = (signal) => host().handle({ method: "GET", url: "/api/search?q=zebra", signal }, ann.ctx);
  const gone = new AbortController();
  gone.abort();
  assert.equal((await ask(gone.signal)).status, 499);
  // dropped while the database answers the list of renders
  const going = new AbortController();
  db.H.wait = async (i) => { if (i.cols?.startsWith("id, rev, kind, title, pinned, updated_at, opened_at")) going.abort(); };
  try { assert.equal((await ask(going.signal)).status, 499); } finally { db.H.wait = async () => {}; }
  assert.equal(reads(), 0);
  const kept = new AbortController();
  const r = JSON.parse((await ask(kept.signal)).body.toString());
  assert.deepEqual([r.total, reads()], [1, 1], "one nobody dropped answers as before");
});

test("hosted search: without the activity column a day word still answers, from when renders were made, changed or opened", async (t) => {
  const { db, person, row } = setup(t), ann = person("ann");
  const a = await ann.doc("Rota", "# Rota\n\nshifts");
  Object.assign(row(a), { updated_at: new Date().toISOString() });
  db.H.before = (i) => (i.op === "select" && /activity->days/.test(i.cols || "") ? { message: "column renders.activity does not exist", code: "42703" } : null);
  try {
    const r = await ann.find("today", "&tz=0");
    assert.deepEqual([ids(r), r.day], [[a], "today"]);
  } finally { db.H.before = null; }
});

test("hosted search: a name with a slip in it is found when nothing has the words as typed, said as near", async (t) => {
  const ann = setup(t).person("ann");
  const a = await ann.doc("Croissant recipe trials", "# Croissant recipe trials\n\nbutter");
  const b = await ann.doc("Sourdough loaves", "# Sourdough loaves\n\nrye");
  await ann.doc("Shop sign ideas", "# Shop sign ideas\n\nblue");
  const c = await ann.find("croisant");
  assert.deepEqual([ids(c), c.results[0].near], [[a], true]);
  assert.deepEqual(ids(await ann.find("sordough")), [b]);
  assert.deepEqual(ids(await ann.find("loaf")), [b], "one for many");
  const typed = await ann.find("butter");
  assert.deepEqual([ids(typed), typed.results[0].near], [[a], undefined], "found as typed: not near");
  assert.equal((await ann.find("zebra")).total, 0);
});

test("hosted search: typing on reads no render twice, and a changed one is read again", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  const id = await ann.doc("Notes", "# Notes\n\nzebra crossing");
  const reads = () => db.calls.filter((c) => c.cols === "id, files:content->files").length;
  await ann.find("zeb");
  const before = reads();
  assert.ok(before >= 1);
  assert.equal((await ann.find("zebra")).total, 1);
  assert.equal(reads(), before);
  const tab = (await ann.call("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body;
  await ann.call("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "# Notes\n\nzebra gone, giraffe here", base: tab.hash });
  assert.match((await ann.find("zebra")).results[0].hits[0].text, /giraffe/);
  assert.equal(reads(), before + 1);
});

test("hosted search: past the renders one search reads, names still count and the rest is said", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  await ann.doc("Seed", "# Seed\n\nzebra");
  const seed = db.rows[0];
  for (let i = 0; i < 130; i++) db.rows.push({ ...structuredClone(seed), id: `copy${i}`, title: i === 0 ? "Zebra itself" : `Copy ${i}`, updated_at: new Date(Date.parse("2026-11-01T00:00:00Z") + i * 1000).toISOString() });
  const r = await ann.find("zebra", "&limit=200");
  assert.equal(r.unread, 31);
  assert.equal(r.total, 101, "100 read, and the old one by its name");
  assert.equal(r.results[0].id, "copy0");
  const again = await ann.find("zebra", "&limit=200");
  assert.equal(again.total, 131, "the next search reads on from there");
  assert.ok(!("unread" in again));
});

test("hosted search: Korean and Japanese words reach the old renders too", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  await ann.doc("Seed", "# Seed\n\nplain words");
  const seed = db.rows[0];
  for (let i = 0; i < 130; i++) db.rows.push({ ...structuredClone(seed), id: `copy${i}`, title: `Copy ${i}`, updated_at: new Date(Date.parse("2026-11-01T00:00:00Z") + i * 1000).toISOString() });
  const old = await ann.doc("Old", "# Old\n\n다음 회의 안건, がんばって");
  db.rows.find((r) => r.id === old).updated_at = "2026-01-01T00:00:00Z";
  for (const q of ["회의", "がんば"]) { const r = await ann.find(q); assert.deepEqual(ids(r), [old], q); assert.ok(!("unread" in r)); }
});

test("hosted search: one letter reads no render, and two searches at once share a read", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  await ann.doc("Zebra", "# Zebra\n\nzoo opening");
  const reads = () => db.calls.filter((c) => c.cols === "id, files:content->files").length;
  assert.equal((await ann.find("z")).total, 1, "its name");
  assert.equal((await ann.find("g")).total, 0);
  assert.equal(reads(), 0);
  const both = await Promise.all([ann.find("zoo"), ann.find("opening")]);
  assert.deepEqual(both.map((r) => r.total), [1, 1]);
  assert.equal(reads(), 1);
});

test("hosted: a pin is kept and isn't an edit, also for another machine", async (t) => {
  const { db, person, newHost } = setup(t), ann = person("ann");
  const id = await ann.doc("Plan", "# Plan\n\nText");
  const row = db.rows[0], was = (row.updated_at = "2026-01-01T00:00:00.000Z");
  const other = newHost();
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`, null, other)).body.pinned, false);
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { pinned: true })).status, 200);
  assert.equal(row.pinned, true);
  assert.equal(row.updated_at, was);
  assert.equal((await ann.call("GET", `/api/artifacts/${id}`, null, other)).body.pinned, true);
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { pinned: false }, other)).status, 200);
  assert.equal(row.pinned, false);
  assert.equal(row.updated_at, was);
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { title: "New" })).status, 200);
  assert.equal(row.title, "New");
  assert.equal(row.pinned, false);
  assert.notEqual(row.updated_at, was, "a new name is an edit");
});

// ---------- what isn't hosted, and what a copy is based on

test("hosted: folders and the archive are refused in plain words, and nothing is kept", async (t) => {
  const { db, person } = setup(t), ann = person("ann");
  const id = await ann.doc("Plan", "# Plan\n\nText");
  const said = { error: "Folders and the archive aren't on the hosted site yet." };
  const rev = db.rows[0].rev;
  for (const body of [{ folder: "f1" }, { folder: null }, { archived: true }, { title: "New", archived: false }]) {
    assert.deepEqual(await ann.call("PATCH", `/api/artifacts/${id}`, body), { status: 400, body: said });
  }
  assert.equal(db.rows[0].rev, rev);
  assert.equal(db.rows[0].title, "Plan");
  for (const more of ["&folder=Clients", "&archived=1"]) assert.deepEqual(await ann.call("GET", `/api/search?q=text${more}`), { status: 400, body: said });
  for (const [m, p] of [["GET", "/api/folders"], ["POST", "/api/folders"], ["PATCH", "/api/folders/f1"]]) assert.deepEqual(await ann.call(m, p), { status: 404, body: said });
  assert.equal((await ann.call("PATCH", `/api/artifacts/${id}`, { title: "New", pinned: true })).status, 200);
  assert.equal(db.rows[0].title, "New");
  assert.equal(db.rows[0].pinned, true);
});

test("hosted: a copy names its original as it is now, also where only the copy is loaded", async (t) => {
  const { newHost, person } = setup(t), ann = person("ann"), bo = person("bo");
  const id = await ann.doc("First", "# First\n\nText");
  const copy = (await ann.call("POST", `/api/artifacts/${id}/duplicate`)).body.id;
  const based = async (host) => (await ann.call("GET", `/api/artifacts/${copy}`, null, host)).body.basedOn;
  assert.deepEqual(await based(), { id, title: "First", url: `/a/${id}` });
  await ann.call("PATCH", `/api/artifacts/${id}`, { title: "First, renamed" });
  assert.deepEqual(await based(newHost()), { id, title: "First, renamed", url: `/a/${id}` });
  await ann.call("DELETE", `/api/artifacts/${id}`);
  const gone = await based(newHost());
  assert.equal(gone?.url ?? null, null, JSON.stringify(gone));
  assert.equal((await ann.call("GET", `/api/artifacts/${await ann.doc("Alone", "# Alone")}`)).body.basedOn, undefined);
  assert.equal((await bo.call("GET", `/api/artifacts/${copy}`)).status, 404);
});

test("hosted: the list still lists, newest first, without the trash", async (t) => {
  const ann = setup(t).person("ann");
  const a = await ann.doc("A", "# A"), b = await ann.doc("B", "# B"), c = await ann.doc("C", "# C");
  await ann.call("DELETE", `/api/artifacts/${b}`);
  const list = (await ann.call("GET", "/api/artifacts")).body;
  assert.deepEqual(list.map((r) => r.id), [c, a]);
  assert.equal(list[0].url, `/a/${c}`);
  assert.ok(list[0].card?.preview?.doc);
});

// ---------- the page's own logic

const NOW = new Date(2026, 11, 19, 15).getTime();
const ago = (hours) => new Date(NOW - hours * 3600000).toISOString();
const ITEMS = [
  { id: "1", type: "doc", title: "Café plan", updatedAt: ago(1), createdAt: ago(900), openedAt: ago(100) },
  { id: "2", type: "sheet", title: "Budget 10", updatedAt: ago(48), createdAt: ago(50), openedAt: null },
  { id: "3", type: "design", title: "Budget 9", pinned: true, updatedAt: ago(24 * 20), createdAt: ago(24 * 21), openedAt: ago(2) },
  { id: "4", type: "code", title: "Untitled", updatedAt: ago(24 * 40), createdAt: ago(24 * 40), openedAt: ago(3) },
];
const pick = (part, more = {}) => F.filterRenders(ITEMS, { choice: { ...F.FRESH, ...part }, now: NOW, ...more }).map((r) => r.id);

test("the page's filters: several types, pinned, changed within, words", () => {
  assert.deepEqual(pick({}), ["1", "2", "3", "4"]);
  assert.deepEqual(pick({ types: ["doc", "sheet"] }), ["1", "2"]);
  assert.deepEqual(pick({ types: ["whiteboard"] }), ["1", "2", "3", "4"], "a type with no renders left hides nothing");
  assert.deepEqual(pick({ pinned: true }), ["3"]);
  assert.deepEqual(pick({ changed: "today" }), ["1"]);
  assert.deepEqual(pick({ changed: "week" }), ["1", "2"]);
  assert.deepEqual(pick({ changed: "month" }), ["1", "2", "3"]);
  assert.deepEqual(pick({ types: ["doc"], pinned: true }), []);
  assert.deepEqual(pick({}, { q: "cafe" }), ["1"]);
  assert.deepEqual(pick({}, { q: "budget sheet" }), ["2"]);
  assert.deepEqual(pick({}, { q: "zebra", inside: new Set(["2", "3"]) }), ["2", "3"]);
  assert.deepEqual(pick({ types: ["design"] }, { q: "zebra", inside: new Set(["2", "3"]) }), ["3"]);
});

test("the page's order: pinned first, then as picked", () => {
  const order = (s) => F.sortRenders(ITEMS, s).map((r) => r.id);
  assert.deepEqual(order("recent"), ["3", "1", "2", "4"]);
  assert.deepEqual(order("opened"), ["3", "4", "1", "2"], "never opened comes last");
  assert.deepEqual(order("name"), ["3", "2", "1", "4"], "untitled after the named ones");
  assert.deepEqual(order("oldest"), ["3", "4", "1", "2"]);
  assert.deepEqual(F.sortRenders(ITEMS.map((r) => ({ ...r, pinned: false })), "name").map((r) => r.id), ["3", "2", "1", "4"], "9 before 10");
});

test("the page's words for kinds and filters, a new kind included", () => {
  const kinds = F.kindsOf(ITEMS);
  assert.deepEqual(kinds, ["doc", "sheet", "design", "code"]);
  assert.equal(F.kindLabel("data"), "Dashboard");
  assert.equal(F.kindLabel("code"), "Code");
  assert.equal(F.kindLabel("constructor"), "Constructor");
  const choice = { ...F.FRESH, types: ["sheet", "doc", "slides"], pinned: true, changed: "week" };
  assert.equal(F.inWords(choice, kinds), "docs and sheets, pinned, changed in the last 7 days");
  assert.equal(F.filtersOn(choice, kinds), 4);
  assert.deepEqual(F.toggleType(["doc"], "doc"), []);
  assert.deepEqual(F.toggleType(["doc"], "sheet"), ["doc", "sheet"]);
});

test("what the page kept last time: read back, and anything odd is the default", () => {
  const c = { types: ["doc"], pinned: true, agent: true, asks: true, maker: "Claude", changed: "week", sort: "opened", view: "grid" };
  assert.deepEqual(F.readChoice(JSON.stringify(c)), c);
  assert.deepEqual(F.readChoice(null), F.FRESH);
  assert.deepEqual(F.readChoice("{nope"), F.FRESH);
  assert.deepEqual(F.readChoice('{"types":"doc","sort":"toString","view":7,"pinned":"yes","changed":null}'), F.FRESH);
  assert.equal(F.readChoice(null, "name").sort, "name", "the order kept by the page before this one");
});

test("a snippet as pieces: text stays text, marks never overlap or run out", () => {
  const text = "a <b>bold</b> word";
  assert.deepEqual(F.segments(text, [[5, 9]]), [{ text: "a <b>", match: false }, { text: "bold", match: true }, { text: "</b> word", match: false }]);
  assert.deepEqual(F.segments("abc", []), [{ text: "abc", match: false }]);
  assert.deepEqual(F.segments("abc", [[0, 2], [1, 9]]), [{ text: "ab", match: true }, { text: "c", match: true }]);
  assert.equal(F.hitLabel({ kind: "comment", where: "Bo · resolved" }), "Comment · Bo · resolved");
  assert.equal(F.hitLabel({ kind: "text", where: "Slide 2" }), "Slide 2");
  assert.equal(F.hitLabel({ kind: "text", where: "" }), "");
});

test("hosted: a design from a .zip becomes a render of the person's, with a row of its own", async (t) => {
  const { db, newHost, person } = setup(t);
  const ann = person("ann"), bob = person("bob");
  const { id } = (await ann.call("POST", "/api/artifacts", { type: "design", title: "Shop" })).body;
  await ann.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "A" }, html: "<p>Linen</p>" }] });
  const host = newHost();
  const out = await host.handle({ method: "GET", url: `/api/artifacts/${id}/export?format=source`, headers: {}, body: null }, ann.ctx);
  assert.equal(out.status, 200, out.body.toString().slice(0, 200));
  const r = await host.handle({ method: "POST", url: "/api/artifacts/import?file=x.zip", headers: { "content-type": "application/zip" }, body: out.body }, bob.ctx);
  const made = JSON.parse(r.body.toString());
  assert.equal(r.status, 201, JSON.stringify(made));
  assert.equal(made.title, "Shop");
  const row = db.rows.find((x) => x.id === made.id);
  assert.equal(row.owner_id, "bob");
  assert.equal((await bob.call("GET", `/api/artifacts/${made.id}/canvas`, null, newHost())).body.canvas.boards["A.dc.html"].title, "A");
  assert.equal((await ann.call("GET", `/api/artifacts/${made.id}`)).status, 404);
});

// ---------- two instances of the site, one render: an edit answered as saved is saved, once

// Ann's client, whose next saves of a render wait for before(), which is told which save it is.
function saveAfter(ctx, before) {
  let n = 0;
  return { ...ctx, supabase: { ...ctx.supabase, from: (table) => {
    const q = ctx.supabase.from(table), { update, then } = q;
    q.update = (v) => { if (v.content) { const k = n++; q.then = (ok, no) => Promise.resolve(before(k)).then(() => new Promise((y, f) => then(y, f))).then(ok, no); } return update(v); };
    return q;
  } } };
}
const send = async (host, ctx, url, body) => {
  const r = await host.handle({ method: "POST", url, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(body)) }, ctx);
  return { status: r.status, body: JSON.parse(r.body.toString()) };
};
const note = (id, text) => ({ op: "item.add", item: { id, kind: "sticky", x: 0, y: 0, w: 100, h: 100, text } });
const slide = (notes) => ({ op: "slide.add", notes });
const KINDS = [
  { type: "design", at: "canvas", mine: [{ op: "note.add", note: { id: "a1", page: "p1", x: 0, y: 0, w: 100, h: 100, text: "mine" } }], theirs: [{ op: "note.add", note: { id: "b1", page: "p1", x: 9, y: 9, w: 100, h: 100, text: "theirs" } }],
    has: (d) => Object.values(d.canvas.notes || {}).map((x) => x.text).sort() },
  { type: "sheet", at: "sheet", mine: [{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }, { op: "cells.set", sheet: "s1", at: "A1", values: [["mine"]] }], theirs: [{ op: "cells.set", sheet: "s1", at: "C3", values: [["theirs"]] }],
    has: (d) => Object.values(d.sheets.s1.cells).map((c) => c.v).sort() },
  { type: "whiteboard", at: "board", mine: [note("a1", "mine")], theirs: [note("b1", "theirs")], has: (d) => Object.values(d.board.items).map((x) => x.text).filter(Boolean).sort() },
  { type: "slides", at: "deck", mine: [slide("mine")], theirs: [slide("theirs")], has: (d) => d.deck.slides.map((x) => x.notes).filter((x) => /^(mine|theirs)$/.test(x)).sort() },
];

for (const K of KINDS) test(`hosted ${K.type}: an edit answered 200 is there when another instance saved in between, and once when it is sent again`, async (t) => {
  const { newHost, person } = setup(t), ann = person("ann"), two = newHost(), one = newHost();
  const made = await ann.call("POST", "/api/artifacts", { type: K.type, title: "Plan" }, two);
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const at = `/api/artifacts/${made.body.id}/${K.at}`;
  const has = async (host) => { const r = await ann.call("GET", at, null, host); assert.equal(r.status, 200, JSON.stringify(r.body)); return K.has(r.body); };
  await has(one);
  const between = saveAfter(ann.ctx, async (k) => { if (!k) assert.equal((await send(two, ann.ctx, `${at}/ops`, { ops: K.theirs, batch: "theirs-001" })).status, 200); });
  const r = await send(one, between, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(!r.body.repeated);
  for (const host of [two, one, newHost()]) assert.deepEqual(await has(host), ["mine", "theirs"]);
  // No answer came: the same batch again, wherever it lands.
  for (const host of [two, one, newHost()]) {
    const again = await send(host, ann.ctx, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
    assert.equal(again.status, 200);
    assert.equal(again.body.repeated, true);
    assert.deepEqual(await has(host), ["mine", "theirs"]);
  }
});

test("hosted: a save that fails, or loses to others twice, is not said or known to be saved; sent again it is, once", async (t) => {
  for (const K of KINDS) {
    const { newHost, person, db } = setup(t), ann = person("ann"), two = newHost(), one = newHost();
    const at = `/api/artifacts/${(await ann.call("POST", "/api/artifacts", { type: K.type, title: "Plan" }, two)).body.id}/${K.at}`;
    const broken = { ...ann.ctx, supabase: { ...ann.ctx.supabase, from: (x) => { const q = ann.ctx.supabase.from(x), { update } = q; q.update = (v) => { update(v); if (v.content) q.then = (ok) => ok({ data: null, error: { message: "it broke" } }); return q; }; return q; } } };
    assert.equal((await send(one, broken, `${at}/ops`, { ops: K.mine, batch: "mine-00001" })).status, 502);
    const busy = saveAfter(ann.ctx, () => { for (const r of db.rows) r.rev++; });
    const lost = await send(one, busy, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
    assert.equal(lost.status, 409);
    assert.equal(lost.body.again, true);   // for the page: later, not no
    const r = await send(one, ann.ctx, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
    assert.ok(r.status === 200 && !r.body.repeated, JSON.stringify(r.body));
    assert.equal((await send(two, ann.ctx, `${at}/ops`, { ops: K.mine, batch: "mine-00001" })).body.repeated, true);
    assert.deepEqual(K.has((await ann.call("GET", at, null, two)).body), ["mine"]);
  }
});

test("hosted sheet: rows put in by a save that lost are listed once, so undo on a page moves by them once", async (t) => {
  const { newHost, person } = setup(t), ann = person("ann"), two = newHost(), one = newHost(), K = KINDS.find((k) => k.type === "sheet");
  const at = `/api/artifacts/${(await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Plan" }, two)).body.id}/sheet`;
  const before = (await ann.call("GET", at, null, one)).body;
  const between = saveAfter(ann.ctx, async (k) => { if (!k) await send(two, ann.ctx, `${at}/ops`, { ops: K.theirs }); });
  const r = await send(one, between, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
  assert.equal(r.body.run, before.run);
  assert.equal(r.body.seq, before.seq + 2);          // theirs and ours, as the row holds them
  const now = (await ann.call("GET", at, null, one)).body;
  assert.equal(now.run, r.body.run);
  assert.equal(now.moves.length, 1);
});

test("By an agent: only the renders whose last write was an agent's change", () => {
  const at = "2026-12-23T10:00:00.000Z", later = "2026-12-23T12:00:00.000Z";
  const items = [
    { id: "a", type: "doc", title: "Plan", updatedAt: at, card: { by: { name: "Claude", at } } },
    { id: "b", type: "doc", title: "Notes", updatedAt: later, card: { preview: null, thumbnail: null } },   // the person wrote after it: the card says no one
    { id: "c", type: "design", title: "Poster", updatedAt: at, card: null },
  ];
  const shown = F.filterRenders(items, { choice: { ...F.FRESH, agent: true }, now: Date.parse(later) });
  assert.deepEqual(shown.map((r) => r.id), ["a"]);
  assert.equal(F.filtersOn({ ...F.FRESH, agent: true }, ["doc"]), 1);
  assert.match(F.inWords({ ...F.FRESH, agent: true }, ["doc"]), /changed last by an agent/);
});

test("Asks you: only the renders where an agent waits for his answer", () => {
  const at = "2026-12-23T10:00:00.000Z";
  const items = [
    { id: "a", type: "doc", title: "Pricing page v2", updatedAt: at, card: { asks: { n: 1, thread: "t1", by: "Claude" } } },
    { id: "b", type: "doc", title: "Notes", updatedAt: at, card: { asks: { n: 0, thread: "t2", by: "Claude" } } },
    { id: "c", type: "design", title: "Poster", updatedAt: at, card: null },
  ];
  assert.deepEqual(F.filterRenders(items, { choice: { ...F.FRESH, asks: true }, now: Date.parse(at) }).map((r) => r.id), ["a"]);
  assert.equal(F.asksYou(items[0]), true);
  assert.equal(F.asksYou(items[2]), false);
  assert.equal(F.filtersOn({ ...F.FRESH, asks: true }, ["doc"]), 1);
  assert.match(F.inWords({ ...F.FRESH, asks: true }, ["doc"]), /where an agent asks you something/);
});

test("hosted: old cards get what an agent asks once; one the database refuses neither stops the others nor is read again on every look", async (t) => {
  const s = setup(t), ann = s.person("ann");
  const ids = [await ann.doc("A", "# A"), await ann.doc("B", "# B"), await ann.doc("C", "# C")];
  const asked = JSON.stringify({ threads: [{ id: "t1", kind: "comment", resolved: false, messages: [{ id: "m1", author: { kind: "agent", name: "Claude" }, text: "Which one?", at: "2026-12-01T00:00:01Z" }] }] });
  for (const id of ids) { const r = s.row(id); r.content = { ...r.content, files: { ...r.content.files, "comments.json": asked } }; r.card = { v: 3, preview: null, thumbnail: null }; }
  // the newest: a card at the size the database takes, which what the agent asks would put past it
  const pad = "x".repeat(64 * 1024 - 120);
  s.row(ids[2]).card = { v: 3, preview: null, thumbnail: null, pad };
  const reads = () => s.db.calls.filter((c) => c.op === "select" && /comments\.json/.test(c.cols)).length;
  await ann.call("GET", "/api/artifacts");
  assert.deepEqual(ids.map((id) => s.row(id).card.v), [4, 4, 3]);
  assert.deepEqual(s.row(ids[0]).card.asks, { n: 1, thread: "t1", by: "Claude", text: "Which one?" });
  const before = reads();
  await ann.call("GET", "/api/artifacts");
  assert.equal(reads(), before, "the refused one is left alone for a while");
});

test("Made by: the person and each agent, as it was made; a maker none has any more narrows nothing", () => {
  const at = "2026-12-20T10:00:00Z";
  const items = [
    { id: "a", type: "doc", title: "Ferry plan", updatedAt: at, card: { maker: "Claude" } },
    { id: "b", type: "doc", title: "Kite notes", updatedAt: at, card: { maker: "" } },
    { id: "c", type: "sheet", title: "Tram costs", updatedAt: at, card: { maker: "Claude", by: { name: "Codex", at } } },
    { id: "d", type: "doc", title: "Old one", updatedAt: at, card: {} },
    { id: "e", type: "doc", title: "Choir", updatedAt: at, card: { maker: "Codex" } },
  ];
  assert.deepEqual(F.makersOf(items), ["", "Claude", "Codex"], "him first, then by how many");
  const only = (maker) => F.filterRenders(items, { choice: { ...F.FRESH, maker }, now: Date.parse(at) }).map((r) => r.id);
  assert.deepEqual(only("Claude"), ["a", "c"], "made by Claude, though Codex changed it last");
  assert.deepEqual(only(""), ["b"], "his own; a card that doesn't say yet isn't his");
  assert.deepEqual(only("Gone agent"), ["a", "b", "c", "d", "e"]);
  assert.deepEqual(F.makersOf(items.slice(0, 1)), [], "one maker: nothing to pick");
  assert.equal(F.filtersOn({ ...F.FRESH, maker: "" }, ["doc"]), 1);
  assert.match(F.inWords({ ...F.FRESH, maker: "" }, ["doc"]), /made by you/);
  assert.match(F.inWords({ ...F.FRESH, maker: "Claude" }, ["doc"]), /made by Claude/);
  assert.equal(F.readChoice(JSON.stringify({ maker: "Claude" })).maker, "Claude");
  assert.equal(F.readChoice(JSON.stringify({ maker: 7 })).maker, null);
  assert.equal(F.readChoice(JSON.stringify({ maker: "x".repeat(61) })).maker, null);
});

test("hosted: a card says who made it, at a save and, for an old card, once as the list is read; the comments aren't read for that", async (t) => {
  const s = setup(t), ann = s.person("ann");
  const mine = await ann.doc("Mine", "# Mine");
  await ann.call("GET", "/api/artifacts");
  assert.equal(s.row(mine).card?.maker, "", "his own, from the save");
  const ids = [await ann.doc("A", "# A"), await ann.doc("B", "# B")];
  const meta = (id) => JSON.parse(s.row(id).content.files["artifact.json"]);
  const put = (id, m) => { const r = s.row(id); r.content = { ...r.content, files: { ...r.content.files, "artifact.json": JSON.stringify({ ...meta(id), ...m }) } }; r.card = { v: 5, preview: null, thumbnail: null }; };
  put(ids[0], { session: "s0123456789ab", agent: "Claude Code" });
  put(ids[1], { session: "s0123456789ab" });
  const comments = () => s.db.calls.filter((c) => c.op === "select" && /comments\.json/.test(c.cols)).length;
  const before = comments();
  await ann.call("GET", "/api/artifacts");
  assert.equal(s.row(ids[0]).card.maker, "Claude Code");
  assert.equal(s.row(ids[1]).card.maker, "Agent", "an agent that gave no name");
  assert.equal(s.row(ids[0]).card.v, 5, "its shape stays");
  assert.equal(comments(), before, "only artifact.json is read for it");
});

test("Your renders: within the week a time says yesterday or the day's name, as the laptop's relTime", () => {
  const now = +new Date(2026, 11, 24, 18, 0);    // a Thursday, this computer's time
  assert.equal(F.dayWord(new Date(2026, 11, 23, 23, 50).toISOString(), now), "yesterday");
  assert.equal(F.dayWord(new Date(2026, 11, 22, 9).toISOString(), now), "Tuesday");
  assert.equal(F.dayWord(new Date(2026, 11, 18, 9).toISOString(), now), "Friday");
  assert.equal(F.dayWord(new Date(2026, 11, 17, 9).toISOString(), now), null, "a week back: the date");
  assert.equal(F.dayWord(new Date(2026, 11, 24, 1).toISOString(), now), null, "today: the hours");
  assert.equal(F.dayWord("nope", now), null);
});
