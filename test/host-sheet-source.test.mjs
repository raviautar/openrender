// A sheet's source read by a page's timer on the hosted site (site/lib/supabase/host.mjs over the fake Supabase, a feed
// of its own): the reading doesn't hold up the person's edits of the sheet (it runs beside the render's turns); a timed
// ask is held to the source's own minutes from the sheet, not to what the page says; two timed readings at a time in a
// process (each may hold some 200 MB at the caps). Made-up words.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { hosted } from "./fake-supabase.mjs";
import { READ_WAIT } from "../lib/sheets.mjs";

process.env.OPENRENDER_FSYNC ??= "0";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let hits = 0, now = 0, most = 0, hold = null, slow = null;      // slow: [{name, go}], each answered when the test says so
const feed = http.createServer(async (q, r) => { hits++; now++; most = Math.max(most, now); try { if (hold) await hold; if (slow) await new Promise((go) => slow.push({ name: q.url.split("?")[1], go })); } finally { now--; } r.writeHead(200, { "content-type": "text/csv" }); r.end("Name,Amount\nRent,100\nFood,31\n"); });
await new Promise((ok) => feed.listen(0, "127.0.0.1", ok));
feed.unref();
const URL = `http://127.0.0.1:${feed.address().port}/costs.csv`;
process.env.OPENRENDER_DATA_HOSTS = `127.0.0.1:${feed.address().port}`;

// A sheet with a source at A1, added as a page would (with its values: nothing is read), every minute.
async function sheetWith(who, every = 1) {
  const id = await who.make("sheet"), at = `/api/artifacts/${id}/sheet`;
  let r = await who.call("POST", `${at}/ops`, { ops: [{ op: "source.add", at: "A1", kind: "url", url: URL, values: [["Name", "Amount"], ["Rent", 100], ["Food", 30]] }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const src = r.body.results[0].id, sheet = r.body.results[0].sheet;
  r = await who.call("POST", `${at}/ops`, { ops: [{ op: "source.update", source: src, every }] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return { id, at, src, sheet };
}
const tick = (who, s, every = 1) => who.call("POST", `${s.at}/pull`, { sheet: s.sheet, source: s.src, every });

test("an edit sent while a timed reading waits on a slow address is saved at once", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann);
  let free; hold = new Promise((ok) => { free = ok; });
  const reading = tick(ann, s);
  await sleep(200);
  const t0 = Date.now();
  const r = await ann.call("POST", `${s.at}/ops`, { ops: [{ op: "cells.set", at: "D2", values: [["paid"]] }] });
  const took = Date.now() - t0;
  free(); hold = null;
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(took < 1500, `the edit waited ${took} ms for the address`);
  assert.equal((await reading).status, 200);
});

test("a timed ask is held to the source's own minutes from the sheet, whatever the page says", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann, 1);
  hits = 0;
  const a = await tick(ann, s, 0.0001);
  await sleep(100);
  const b = await tick(ann, s, 0.0001);
  assert.equal(a.status, 200);
  assert.equal(b.body.skip, true, JSON.stringify(b.body));
  assert.equal(hits, 1);
});

test("timed readings run two at a time in a process, one of a person's, the next waiting for one to end", async (t) => {
  const w = hosted(t), ann = w.person("ann"), ben = w.person("ben"), sheets = [];
  for (let i = 0; i < 4; i++) sheets.push([ann, await sheetWith(ann)]);
  let free; hold = new Promise((ok) => { free = ok; });
  most = 0;
  const all = sheets.map(([who, s]) => tick(who, s));
  await sleep(400);
  assert.equal(most, 1, "a person's own go one after the other");
  // so there is a turn for somebody else, whose address is read while Ann's slow ones wait
  const other = await sheetWith(ben), his = tick(ben, other);
  await sleep(400);
  assert.equal(most, 2);
  free(); hold = null;
  assert.deepEqual((await Promise.all([...all, his])).map((x) => x.status), [200, 200, 200, 200, 200]);
  assert.equal(most, 2);
});

test("an agent's refresh of a slow address, or its new range from one, doesn't hold up an edit either, and the address is read once", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann);
  for (const [what, url, body, name] of [["refresh", `${s.at}/sources/${s.src}/refresh`, { author: "Claude" }, "D3"], ["a new range", `${s.at}/sources`, { url: URL, at: "F1", author: "Claude" }, "D4"]]) {
    let free; hold = new Promise((ok) => { free = ok; }); hits = 0;
    const filled = ann.call("POST", url, body);
    await sleep(250);
    const t0 = Date.now();
    const saving = ann.call("POST", `${s.at}/ops`, { ops: [{ op: "cells.set", at: name, values: [["paid"]] }] });
    const r = await Promise.race([saving, sleep(1500)]), took = Date.now() - t0;
    free(); hold = null;
    await saving;
    assert.ok(r, `${what}: the edit waited more than ${took} ms for the address`);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const got = await filled;
    assert.equal(got.status, 200, `${what}: ${JSON.stringify(got.body)}`);
    assert.equal(hits, 1, `${what}: the address is read once`);
  }
  const { cells } = Object.values((await ann.call("GET", s.at)).body.sheets)[0];
  assert.deepEqual([cells.B3?.v, cells.G3?.v, cells.D3?.v, cells.D4?.v], [31, 31, "paid", "paid"], "both readings and both edits are in the sheet");
});

test("an address that can't be read is said to the agent, and nothing is written", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann);
  const rev = (await ann.call("GET", s.at)).body.seq;
  const r = await ann.call("POST", `${s.at}/sources`, { url: "http://10.0.0.1/costs.csv", at: "F1", author: "Claude" });
  assert.ok(r.status >= 400 && r.body.error, JSON.stringify(r));
  assert.equal((await ann.call("GET", s.at)).body.seq, rev);
});

test("only the site reads ahead: ahead in an address is nothing, the range is written", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann);
  for (const [k, q] of ["?ahead=read", "?ahead=h123", "?x=1&ahead=read"].entries()) {
    const r = await ann.call("POST", `${s.at}/sources${q}`, { url: URL, at: `${"FIL"[k]}1`, author: "Claude" });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal("held" in r.body, false); assert.ok(r.body.source, JSON.stringify(r.body));
  }
  const { cells } = Object.values((await ann.call("GET", s.at)).body.sheets)[0];
  assert.deepEqual([cells.G3?.v, cells.J3?.v, cells.M3?.v], [31, 31, 31]);
});

test("readings of slow addresses: two of a person's at a time and four in all, eight wait, one more is refused in a sentence; then there is room again", async (t) => {
  const w = hosted(t), ann = w.person("ann"), s = await sheetWith(ann), others = [w.person("bob"), w.person("cy"), w.person("dee")];
  const theirs = []; for (const o of others) theirs.push([o, await sheetWith(o)]);
  const more = (who, x, n, from = 10) => Array.from({ length: n }, (_, i) => who.call("POST", `${x.at}/sources`, { url: URL, at: `A${from + i * 5}`, author: "Claude" }));
  let free; hold = new Promise((ok) => { free = ok; }); most = 0;
  const mine = more(ann, s, 12);
  await sleep(600);
  assert.equal(most, 2, "two of one person's at a time");
  const rest = theirs.flatMap(([o, x]) => [...more(o, x, 1), o.call("POST", `${x.at}/pull`, { url: URL })]);      // an agent's, and a person's own
  await sleep(600);
  assert.equal(most, 4, "four in all");
  free(); hold = null;
  const r = await Promise.all(mine);
  assert.deepEqual(r.map((x) => x.status).sort(), [...Array(10).fill(200), 429, 429]);
  assert.match(r.find((x) => x.status === 429).body.error, /^Too many addresses are being read just now\. Nothing was changed; try again in a minute\.$/);
  assert.deepEqual((await Promise.all(rest)).map((x) => x.status), Array(6).fill(200));
  assert.equal(most, 4);
  // each was let go of once it was in (it would hold its place for a minute)
  const t0 = Date.now();
  for (const x of await Promise.all(more(ann, s, 6, 200))) assert.equal(x.status, 200, JSON.stringify(x.body));
  assert.ok(Date.now() - t0 < 20000, `${Date.now() - t0} ms`);
});

test("the turns go round by person: one who asks for a slow address after somebody's ten has the next turn that ends", async (t) => {
  const w = hosted(t), [ann, bob, cy] = ["ann", "bob", "cy"].map((n) => w.person(n)), at = new Map();
  for (const o of [ann, bob, cy]) at.set(o, await sheetWith(o));
  const read = (who, name) => who.call("POST", `${at.get(who).at}/pull`, { url: `${URL}?${name}` });
  const until = async (n) => { for (let i = 0; i < 100 && slow.length < n; i++) await sleep(20); await sleep(60); return slow.slice(0).map((x) => x.name); };
  slow = []; const all = [];
  try {
    for (const n of ["ann1", "ann2"]) all.push(read(ann, n)); await until(2);
    for (const n of ["bob1", "bob2"]) all.push(read(bob, n)); await until(4);
    for (let i = 3; i <= 8; i++) all.push(read(ann, `ann${i}`)); await sleep(150);
    all.push(read(cy, "cy1")); await sleep(150);
    assert.equal(slow.length, 4, "four in all");
    slow.find((x) => x.name === "ann1").go();
    assert.equal((await until(5))[4], "cy1");
  } finally { const s = slow; slow = null; for (const x of s) x.go(); }
  assert.deepEqual((await Promise.all(all)).map((x) => x.status), Array(all.length).fill(200));
});

test("a wait for a turn ends by itself: a person and an agent are told in a sentence and nothing is written; a timed reading is asked for again when due", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), cy = w.person("cy"), a = await sheetWith(ann), b = await sheetWith(bob), c = await sheetWith(cy);
  const late = "The addresses before this one are slow. Nothing was changed; try again in a minute.", rev = (await cy.call("GET", c.at)).body.seq, all = [], ms = READ_WAIT.ms;
  assert.equal(ms, 20000);
  slow = [];
  try {
    for (const [o, x] of [[ann, a], [bob, b]]) for (const n of [1, 2]) all.push(o.call("POST", `${x.at}/pull`, { url: `${URL}?${n}` }));
    for (let i = 0; i < 100 && slow.length < 4; i++) await sleep(20);
    READ_WAIT.ms = 300;
    const r = await Promise.all([cy.call("POST", `${c.at}/pull`, { url: `${URL}?cy` }), cy.call("POST", `${c.at}/sources/${c.src}/refresh`, { author: "Claude" })]);
    assert.deepEqual(r.map((x) => [x.status, x.body.error]), [[429, late], [429, late]]);
    assert.equal(slow.length, 4, "it was never read");
    // timed ones have turns of their own, two, one a person: the third isn't read, isn't said to be, and is read the next time
    const first = [tick(ann, a), tick(bob, b)];
    for (let i = 0; i < 100 && slow.length < 6; i++) await sleep(20);
    const third = await tick(cy, c);
    assert.deepEqual([third.status, third.body.skip, third.body.checked], [200, true, undefined], JSON.stringify(third.body));
    all.push(...first);
  } finally { const s = slow; slow = null; READ_WAIT.ms = ms; for (const x of s) x.go(); }
  assert.deepEqual((await Promise.all(all)).map((x) => x.status), Array(all.length).fill(200));
  assert.equal((await cy.call("GET", c.at)).body.seq, rev);
  const again = await tick(cy, c);
  assert.equal(again.status, 200); assert.ok(!again.body.skip, JSON.stringify(again.body).slice(0, 200));
});

test("the rows a dashboard reads from a sheet come with the cells they stand in, for a press on a number, also after rows were put in", async (t) => {
  const w = hosted(t), ann = w.person("ann"), id = await ann.make("sheet"), at = `/api/artifacts/${id}/sheet/ops`;
  await ann.call("POST", at, { ops: [{ op: "cells.set", at: "B2", values: [["Order", "Status", "Amount"], ["O-1", "Open", 45], ["O-2", "Done", 80], ["O-3", "Open", 20], ["O-4", "Done", 12]] }] });
  const d = (await ann.call("POST", `/api/artifacts/${id}/turn-into`, { to: "data" })).body.id, name = Object.keys((await ann.call("GET", `/api/artifacts/${d}/dash`)).body.datasets)[0];
  const place = async () => { const { place: p, rows } = (await ann.call("POST", `/api/artifacts/${d}/dash/source/${name}`, {})).body; return [p.artifact, p.cols, p.rows, rows.length]; };
  assert.deepEqual(await place(), [id, ["B", "C", "D"], [[3, 4]], 4]);
  await ann.call("POST", at, { ops: [{ op: "rows.insert", at: 1, count: 2 }] });
  assert.deepEqual(await place(), [id, ["B", "C", "D"], [[5, 4]], 4]);
});
