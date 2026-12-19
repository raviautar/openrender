// Your renders on the hosted site: search inside renders, what the site refuses (folders, the archive), what a copy is
// based on, and the page's own filter, sort and snippet logic. The database is a small in-memory stand-in for the parts
// of the Supabase client that host.mjs calls; supabase/tests run the real one.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHost } from "../site/lib/supabase/host.mjs";
import * as F from "../site/app/(app)/renders/filter.mjs";
import { ROOT } from "./helpers.mjs";

// ---------- the stand-in

// A select column: its value in a row, "name:content->a->>b" reading into a JSON one.
function readCol(row, col) {
  const [, name, from] = /^(?:(\w+):)?(.+)$/.exec(col.trim());
  const [first, ...steps] = from.split(/(->>|->)/);
  let v = row[first];
  for (let i = 0; i < steps.length; i += 2) {
    v = v?.[steps[i + 1].replace(/^"|"$/g, "")] ?? null;
    if (steps[i] === "->>" && v != null && typeof v !== "string") v = JSON.stringify(v);
  }
  return [name || first, v];
}

// Postgres' like: % any run, _ one character, \ the next one as it is.
function like(text, pattern) {
  let re = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    re += c === "%" ? "[\\s\\S]*" : c === "_" ? "[\\s\\S]" : (c === "\\" ? pattern[++i] : c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, "iu").test(text ?? "");
}

function fakeDb() {
  const rows = [], files = new Map(), calls = [];
  let clock = Date.parse("2026-12-01T10:00:00Z");
  const now = () => new Date((clock += 1000)).toISOString();

  function from(owner) {
    let op = "select", cols = "*", values = null, one = null, max = Infinity, order = null;
    const tests = [], q = {};
    const where = (t) => { tests.push(t); return q; };
    const get = (row, col) => readCol(row, col)[1];
    Object.assign(q, {
      select(c) { cols = c; return q; },
      update(v) { op = "update"; values = v; return q; },
      insert(v) { op = "insert"; values = v; return q; },
      delete() { op = "delete"; return q; },
      eq: (c, v) => where((r) => get(r, c) === v),
      is: (c, v) => where((r) => (get(r, c) ?? null) === v),
      in: (c, v) => where((r) => v.includes(get(r, c))),
      lt: (c, v) => where((r) => get(r, c) < v),
      not: (c, how, v) => { assert.equal(how, "is"); return where((r) => (get(r, c) ?? null) !== v); },
      ilike: (c, p) => where((r) => like(get(r, c), p)),
      order(c, { ascending }) { order = [c, ascending ? 1 : -1]; return q; },
      limit(n) { max = n; return q; },
      single() { one = "must"; return q; },
      maybeSingle() { one = "may"; return q; },
      then: (ok, no) => Promise.resolve().then(run).then(ok, no),
    });
    function run() {
      calls.push({ op, cols });
      let hit;
      if (op === "insert") {
        hit = [{ id: values.id, owner_id: owner, rev: 1, pinned: false, summary: "", card: null, activity: {}, opened_at: null, deleted_at: null, ...structuredClone(values), created_at: now(), updated_at: now() }];
        rows.push(hit[0]);
      } else {
        hit = rows.filter((r) => r.owner_id === owner && tests.every((t) => t(r)));   // row level security
        if (op === "update") for (const r of hit) {
          const moved = ["content", "title"].some((k) => k in values && JSON.stringify(values[k]) !== JSON.stringify(r[k]));
          Object.assign(r, structuredClone(values), moved ? { updated_at: now() } : {});
        }
        if (op === "delete") for (const r of hit) rows.splice(rows.indexOf(r), 1);
      }
      if (order) hit = [...hit].sort((a, b) => order[1] * String(a[order[0]] ?? "").localeCompare(String(b[order[0]] ?? "")));
      const data = hit.slice(0, max).map((r) => structuredClone(Object.fromEntries(cols.split(",").map((c) => readCol(r, c)))));
      if (one && data.length !== 1) return { data: null, error: one === "must" ? { message: "not one row" } : null };
      return { data: one ? data[0] : data, error: null };
    }
    return q;
  }
  const storage = { from: () => ({
    list: async () => ({ data: [], error: null }),
    upload: async (p, buf) => { files.set(p, Buffer.from(buf)); return { error: null }; },
    download: async (p) => (files.has(p) ? { data: new Blob([files.get(p)]), error: null } : { data: null, error: { message: "not found" } }),
    remove: async (ps) => { for (const p of ps) files.delete(p); return { error: null }; },
  }) };
  return { rows, calls, client: (owner) => ({ from: () => from(owner), storage, rpc: async () => ({ data: { views: 1 }, error: null }) }) };
}

function setup(t) {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "or-host-home-"));
  const db = fakeDb();
  const hosts = [];
  const newHost = () => { const h = createHost({ repoRoot: ROOT, tmpRoot: path.join(tmpRoot, String(hosts.length)) }); hosts.push(h); return h; };
  t.after(async () => { for (const h of hosts) await h.close(); fs.rmSync(tmpRoot, { recursive: true, force: true }); });
  const person = (id) => {
    const ctx = { supabase: db.client(id), user: { id, email: `${id}@example.invalid`, name: id } };
    const call = async (method, url, body, host = hosts[0]) => {
      const r = await host.handle({ method, url, headers: body ? { "content-type": "application/json" } : {}, body: body ? Buffer.from(JSON.stringify(body)) : null }, ctx);
      return { status: r.status, body: JSON.parse(r.body.toString()) };
    };
    return {
      ctx, call,
      find: async (q, more = "", host) => (await call("GET", `/api/search?q=${encodeURIComponent(q)}${more}`, null, host)).body,
      async doc(title, markdown) {
        const { id: doc } = (await call("POST", "/api/artifacts", { type: "doc", title })).body;
        const tab = (await call("GET", `/api/artifacts/${doc}/doc/tabs/t1`)).body;
        const put = await call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown, base: tab.hash });
        assert.equal(put.status, 200, JSON.stringify(put.body));
        return doc;
      },
    };
  };
  newHost();
  return { db, newHost, person };
}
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
  const c = { types: ["doc"], pinned: true, changed: "week", sort: "opened", view: "grid" };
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
  const r = await host.handle({ method: "POST", url: "/api/artifacts/import?title=x", headers: { "content-type": "application/zip" }, body: out.body }, bob.ctx);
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

test("hosted sheet: rows put in by a save that lost are listed once, under a new run, so undo on a page moves by them once", async (t) => {
  const { newHost, person } = setup(t), ann = person("ann"), two = newHost(), one = newHost(), K = KINDS.find((k) => k.type === "sheet");
  const at = `/api/artifacts/${(await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Plan" }, two)).body.id}/sheet`;
  const before = (await ann.call("GET", at, null, one)).body;
  const between = saveAfter(ann.ctx, async (k) => { if (!k) await send(two, ann.ctx, `${at}/ops`, { ops: K.theirs }); });
  const r = await send(one, between, `${at}/ops`, { ops: K.mine, batch: "mine-00001" });
  assert.notEqual(r.body.run, before.run);
  const now = (await ann.call("GET", at, null, one)).body;
  assert.equal(now.run, r.body.run);
  assert.equal(now.moves.length, 1);
});
