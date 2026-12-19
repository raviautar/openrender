// Edits sent by the save queue (viewer/save-queue.js) to the hosted site, where every instance has a copy of the render's
// folder of its own and .batches.json goes along in the row: an instance that stops halfway, a save that meets someone
// else's, an answer that is lost, and a server that can save some things and not others.
//   SEEDS=100 FROM=1 node --test test/host-batches.test.mjs       more of the random ones

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { hosted } from "./fake-supabase.mjs";
import { createSaveQueue } from "../viewer/save-queue.js";

const SEEDS = Number(process.env.SEEDS) || 4, FROM = Number(process.env.FROM) || 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), never = () => new Promise(() => {});
function chance(seed) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
async function until(fn, what, ms = 20000) { for (const end = Date.now() + ms; !(await fn());) { if (Date.now() > end) assert.fail(`never: ${what}`); await sleep(5); } }

const sticky = (text) => ({ op: "item.add", item: { kind: "sticky", text, x: 0, y: 0, w: 100, h: 100 } });
const stroke = { op: "item.add", item: { kind: "stroke", d: "M0 0 " + "L123.4 567.8 ".repeat(1600), color: "#111", x: 0, y: 0, w: 10, h: 10 } };
const note = (text) => ({ op: "note.add", note: { text, x: 0, y: 0 } });
const FAST = { wait: () => 5, timeout: () => 60000, online: () => true, storage: null };
const ids = (w, id) => JSON.parse(w.row(id).content.files[".batches.json"] || "null");
const textIn = (w, id, rel) => { const c = w.row(id).content, i = c.blobs[rel]; return c.files[rel] ?? w.db.files.get(`ann/${id}/${i.key || rel}`).toString(); };
const times = (w, id, rel, word) => textIn(w, id, rel).split(word).length - 1;

// The kinds whose edits go in batches: where they are sent, one edit (made twice it is there twice), and the file it ends up in.
const KINDS = {
  whiteboard: { url: "board/ops", ops: (t) => [sticky(t)], file: "whiteboard.json" },
  design: { url: "canvas/ops", ops: (t) => [note(t)], file: "project/canvas.json" },
  sheet: { url: "sheet/ops", ops: (t) => [{ op: "rows.insert", sheet: "s1", at: 1, count: 1 }, { op: "cells.set", sheet: "s1", at: "A1", values: [[t]] }], file: "project/sheets/s1.json" },
};
// A page's queue, its requests going to the host that to() gives.
function queueOf(a, id, kind, to, more = {}) {
  const refused = [];
  const q = createSaveQueue({
    url: `/api/artifacts/${id}/${KINDS[kind].url}`, client: "page1", again: [409], ...FAST,
    fetch: async (url, o) => { const r = await a.call(o.method, url, JSON.parse(o.body), to()); return new Response(JSON.stringify(r.body), { status: r.status }); },
    onRefused: (m, list, how) => refused.push({ m, ops: list.flatMap((b) => b.ops), ...how }), ...more,
  });
  return Object.assign(q, { refusals: refused });
}

for (const kind of Object.keys(KINDS)) {
  const K = KINDS[kind], at = (id) => `/api/artifacts/${id}/${K.url}`;

  test(`${kind}: an instance stops before or after its save; the page asks another one, and the edit is in once`, async (t) => {
    const w = hosted(t), a = w.person("ann"), id = await a.make(kind), two = w.newHost();
    good(await a.call("GET", `/api/artifacts/${id}`, null, two), "both have it");
    const edit = { ops: K.ops("firstword"), batch: "b-one-111", client: "page1" };
    // Stopped when the files in its own folder were written, and the row was not.
    let hung = 0;
    w.db.H.wait = (i) => (i.op === "update" && i.values.content && !hung++ ? never() : null);
    a.call("POST", at(id), edit);
    await until(() => hung, "the save is under way");
    const first = good(await a.call("POST", at(id), edit, two), "sent again");
    assert.ok(!first.repeated);
    assert.equal(times(w, id, K.file, "firstword"), 1);
    // Stopped when the row was written, before it answered.
    const next = { ops: K.ops("nextword"), batch: "b-two-222", client: "page1" }, three = w.newHost();
    let done = 0;
    w.db.H.wait = async () => {};
    w.db.H.after = (i) => (i.op === "update" && i.values.content && !done++ ? never() : null);
    a.call("POST", at(id), next, two);
    await until(() => done, "saved, not answered");
    assert.equal(good(await a.call("POST", at(id), next, three), "sent again").repeated, true);
    assert.equal(times(w, id, K.file, "nextword"), 1);
    assert.ok(!ids(w, id).doing);
  });

  test(`${kind}: the same edit on two instances at the same moment, and another one's in between: each is in once`, async (t) => {
    const w = hosted(t), a = w.person("ann"), id = await a.make(kind), two = w.newHost(), three = w.newHost();
    for (const h of [two, three]) good(await a.call("GET", `/api/artifacts/${id}`, null, h), "all have it");
    for (let n = 0; n < 5; n++) {
      w.db.H.wait = () => sleep(Math.random() * 6);
      const mine = { ops: K.ops(`mine${n}x`), batch: `b-mine-${n}00`, client: "page1" }, theirs = { ops: K.ops(`theirs${n}x`), batch: `b-theirs-${n}0`, client: "page2" };
      const got = await Promise.all([a.call("POST", at(id), mine), a.call("POST", at(id), mine, two), a.call("POST", at(id), theirs, three)]);
      // Told to come again, as the page does.
      for (const [i, b] of [mine, mine, theirs].entries()) for (let k = 0; got[i].status === 409 && k < 20; k++) { assert.equal(got[i].body.again, true); got[i] = await a.call("POST", at(id), b, [undefined, two, three][i]); }
      for (const r of got) good(r, "saved");
      for (const x of [`mine${n}x`, `theirs${n}x`]) assert.equal(times(w, id, K.file, x), 1, x);
    }
  });
}

test("an edit the files can't be written for is not noted as made, whichever instance it is sent to again", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard"), two = w.newHost(), at = `/api/artifacts/${id}/board/ops`;
  good(await a.call("POST", at, { ops: [sticky("there")], batch: "b-zero-000", client: "page1" }), "drawn");
  // The disk is full from the moment the edit is announced on, also for putting the list back.
  const open = fs.openSync;
  let announced = 0;
  t.after(() => { fs.openSync = open; });
  fs.openSync = (f, flags, ...x) => { if (String(f).startsWith(w.tmpRoot) && /w|a/.test(String(flags)) && announced++) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); return open(f, flags, ...x); };
  const edit = { ops: [sticky("late")], batch: "b-one-111", client: "page1" };
  const r = await a.call("POST", at, edit);
  fs.openSync = open;
  assert.ok(r.status >= 500, String(r.status));
  assert.ok(!ids(w, id).doing);
  const again = good(await a.call("POST", at, edit, two), "sent again");
  assert.ok(!again.repeated);
  assert.equal(times(w, id, "whiteboard.json", "late"), 1);
});

test("a save that fails because of the site is never the edit's fault: the page waits, and it is saved when the site is back", async (t) => {
  // Edits in a whiteboard past 1 MB need the bucket, and room on the instance's disk; what check() writes doesn't.
  const rename = fs.renameSync;
  t.after(() => { fs.renameSync = rename; });
  for (const [what, broken, code] of [["the bucket takes nothing", (i) => i.op === "upload"], ["the row can't be written", (i) => i.op === "update"], ["nothing answers", () => true], ["the bucket isn't there", (i) => i.op === "upload" && { message: "Bucket not found", status: 400, statusCode: "404" }],
    ["the disk is full", null, "ENOSPC"], ["the disk is busy", null, "EMFILE"]].map(([a, b, c]) => [a, b || (() => false), c])) {
    const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard");
    good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 60 }, () => stroke) }), "drawn");
    w.db.H.before = (i) => { const no = broken(i); return no ? (no.message ? no : "fetch failed") : null; };
    if (code) fs.renameSync = (from, to) => { if (String(to).startsWith(w.tmpRoot) && String(to).endsWith("whiteboard.json")) throw Object.assign(new Error(code), { code }); return rename(from, to); };
    let asked = 0;
    const q = queueOf(a, id, "whiteboard", () => (asked++, undefined));
    q.add([sticky("kept")]);
    await until(() => asked > 12, what);
    assert.deepEqual(q.refusals, [], what);
    assert.equal(q.size, 1, what);
    w.db.H.before = null;
    fs.renameSync = rename;
    await until(() => !q.size, `${what}: saved`);
    q.stop();
    assert.equal(times(w, id, "whiteboard.json", "kept"), 1, what);
  }
});

test("an edit the site always fails on is given up, and those after it are saved; one refused is refused everywhere", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard"), hosts = [undefined, w.newHost(), w.newHost()];
  let k = 0;
  const bad = fs.renameSync;
  t.after(() => { fs.renameSync = bad; });
  fs.renameSync = (from, to) => { if (String(to).startsWith(w.tmpRoot) && String(to).endsWith("whiteboard.json") && fs.readFileSync(from, "utf8").includes("poison")) throw new Error("it broke"); return bad(from, to); };
  const err = console.error;
  console.error = () => {};
  t.after(() => { console.error = err; });
  const q = queueOf(a, id, "whiteboard", () => hosts[k++ % 3]);
  q.add([sticky("poison")]);
  q.add([sticky("after it")]);
  await until(() => !q.size, "done");
  q.stop();
  assert.equal(q.refusals.length, 1);
  assert.equal(q.refusals[0].gaveUp, true);
  assert.equal(times(w, id, "whiteboard.json", "poison"), 0);
  assert.equal(times(w, id, "whiteboard.json", "after it"), 1);
  const no = { ops: [{ op: "item.add", item: { kind: "nothing" } }], batch: "b-no-11111", client: "page1" };
  for (const h of hosts) assert.equal((await a.call("POST", `/api/artifacts/${id}/board/ops`, no, h)).status, 400);
  assert.equal(ids(w, id).refused.filter(([x]) => x === no.batch).length, 1);
});

test("an edit the database or the storage says no to is given up, and those after it are saved", async (t) => {
  for (const [op, no] of [["update", { message: "unsupported Unicode escape sequence", code: "22P05" }], ["upload", { message: "The object exceeded the maximum allowed size", status: 400, statusCode: "413" }], ["upload", { message: "Invalid key", status: 400, statusCode: "InvalidKey" }]]) {
    const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard");
    good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 60 }, () => stroke) }), "drawn");
    const q = queueOf(a, id, "whiteboard", () => undefined);
    w.db.H.before = (i) => (i.op === op && q.pending[0]?.ops[0].item.text === "poison" && !asks ? no : null);
    let asks = false;
    const call = a.call;
    a.call = async (m, u, b, h) => { asks = Array.isArray(b.batches); return call(m, u, b, h); };
    q.add([sticky("poison")]);
    q.add([sticky("after it")]);
    await until(() => !q.size, op);
    q.stop();
    assert.equal(q.refusals.length, 1, op);
    assert.match(q.refusals[0].m, new RegExp(no.message));
    assert.equal(times(w, id, "whiteboard.json", "poison"), 0);
    assert.equal(times(w, id, "whiteboard.json", "after it"), 1);
  }
});

test("asked whether it can save: yes only when the row was written, and a render that is full says so", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard"), at = `/api/artifacts/${id}/board/ops`, ask = () => a.call("POST", at, { batches: [], client: "page1" });
  const rev = w.row(id).rev;
  good(await ask(), "can");
  assert.equal(w.row(id).rev, rev + 1);
  w.db.H.before = (i) => (i.op === "update" ? "fetch failed" : null);
  assert.equal((await ask()).status, 502);
  w.db.H.before = (i) => (i.op === "select" ? "fetch failed" : null);
  assert.equal((await ask()).status, 502);
  w.db.H.before = null;
  // Somebody else saves at that moment: it is asked again by itself.
  good(await a.call("POST", at, { ops: [sticky("theirs")] }, w.newHost()), "theirs");
  good(await ask(), "can");
  assert.equal(times(w, id, "whiteboard.json", "theirs"), 1);
  // Full: an edit is refused in words, not kept waiting.
  for (let i = 0; i < 21; i++) w.row(id).content.files[`project/notes${i}.txt`] = "x".repeat(1000 * 1000);
  w.row(id).rev++;
  assert.equal((await ask()).status, 413);
  const q = queueOf(a, id, "whiteboard", () => undefined);
  q.add([sticky("too much")]);
  await until(() => !q.size, "refused");
  q.stop();
  assert.match(q.refusals[0].m, /the most the site can keep in one/);
  assert.equal(times(w, id, "whiteboard.json", "theirs"), 1);
});

// Three pages, three instances that stop and are replaced, a database and a bucket that lose and refuse things.
const here = new AsyncLocalStorage();
async function run(t, kind, seed) {
  const R = chance(seed), K = KINDS[kind], w = hosted(t), a = w.person("ann"), id = await a.make(kind);
  const pick = (l) => l[Math.floor(R() * l.length)];
  let hosts = [{ h: w.newHost() }, { h: w.newHost() }, { h: w.newHost() }], calm = false;
  if (kind === "whiteboard" && R() < 0.5) good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 52 }, () => stroke) }), "big");
  w.db.H.wait = async () => { const on = here.getStore(); if (R() < 0.3) await sleep(R() * 4); if (on?.dead) await never(); };
  w.db.H.before = async (i) => { if (here.getStore()?.dead) await never(); return !calm && R() < (i.op === "upload" ? 0.2 : 0.06) ? "fetch failed" : null; };
  w.db.H.after = async () => { if (here.getStore()?.dead) await never(); return !calm && R() < 0.06 ? "TypeError: fetch failed" : null; };
  const told = [], made = [];
  const send = async (url, o) => {
    const on = pick(hosts);
    if (!calm && R() < 0.05) { on.dead = true; hosts = hosts.map((x) => (x === on ? { h: w.newHost() } : x)); }      // what it is doing stops where it is
    const go = here.run(on, () => a.call(o.method, url, JSON.parse(o.body), on.h));
    const given = new Promise((_, no) => o.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    given.catch(() => {});
    const r = await Promise.race([go, given]);
    if (!calm && R() < 0.1) throw new TypeError("fetch failed");
    return new Response(JSON.stringify(r.body), { status: r.status });
  };
  const pages = [1, 2, 3].map((n) => createSaveQueue({ url: `/api/artifacts/${id}/${K.url}`, client: `page${n}`, together: n !== 3, again: [409], ...FAST, timeout: () => 400, fetch: send, onRefused: (m, list) => { for (const b of list) told.push({ m, text: JSON.stringify(b.ops) }); } }));
  for (let n = 1; n <= 24; n++) { const word = `edit no ${n}.`; made.push(word); pick(pages).add(K.ops(word)); if (R() < 0.6) await sleep(R() * 10); }
  await sleep(60);
  calm = true;
  await until(() => pages.every((q) => !q.size), `seed ${seed}: all sent`, 60000);
  pages.forEach((q) => q.stop());
  assert.deepEqual(told, [], `seed ${seed}`);
  for (const word of made) assert.equal(times(w, id, K.file, word), 1, `${kind}, seed ${seed}: ${word}`);
  assert.ok(!ids(w, id).doing, `seed ${seed}`);
}
for (const kind of Object.keys(KINDS)) test(`${kind}: three pages, instances that stop, saves that meet and answers that are lost: every edit is in once`, async (t) => {
  for (let s = FROM; s < FROM + SEEDS; s++) await run(t, kind, s);
});
