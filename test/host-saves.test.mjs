// The hosted site keeping what people save when something goes wrong in between: a file that doesn't come down, a delete
// and its Undo while the render still loads, two people saving one big file, an answer that gets lost, a render that
// grows for hours, names the storage server doesn't take, and a temp folder with an end.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
process.env.OPENRENDER_TMP_MB = "1";
const { hosted } = await import("./fake-supabase.mjs");
const { keepTo } = await import("../lib/files.mjs");
const { hashFolder: hashOf, purgeRow } = await import("../site/lib/supabase/host.mjs");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const stroke = (points) => ({ op: "item.add", item: { kind: "stroke", d: "M0 0 " + "L123.4 567.8 ".repeat(points), color: "#111", x: 0, y: 0, w: 10, h: 10 } });
const sticky = (text) => ({ op: "item.add", item: { kind: "sticky", text, x: 0, y: 0, w: 100, h: 100 } });
// A whiteboard past 1 MB: its file is in the bucket.
async function bigBoard(a) {
  const id = await a.make("whiteboard");
  good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 60 }, () => stroke(1600)) }), "drawn");
  return id;
}
const textIn = (w, id, rel) => { const c = w.row(id).content, i = c.blobs[rel]; return c.files[rel] ?? w.db.files.get(`ann/${id}/${i.key || rel}`).toString(); };

test("a file the render is made of that doesn't come down: nothing is saved, and the next try has it all", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a), two = w.newHost();
  const before = textIn(w, id, "whiteboard.json");
  w.db.H.before = (i) => (i.op === "download" ? "fetch failed" : null);
  const r = await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: [sticky("one more")] }, two);
  assert.equal(r.status, 503);
  assert.match(r.body.error, /Nothing was changed; try again/);
  assert.equal(textIn(w, id, "whiteboard.json"), before);
  w.db.H.before = null;
  good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: [sticky("one more")] }, two), "again");
  const now = JSON.parse(textIn(w, id, "whiteboard.json"));
  assert.equal(Object.keys(now.items).length, 61);
});

test("one download that fails once is asked for again, and nobody notices", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a);
  let n = 0;
  w.db.H.before = (i) => (i.op === "download" && i.p.includes(".blobs/") && !n++ ? "fetch failed" : null);
  const b = good(await a.call("GET", `/api/artifacts/${id}/board`, null, w.newHost()), "read");
  assert.equal(Object.keys((b.board || b).items).length, 60);
});

test("deleted while it is still loading, then Undo, then an edit: all of it is there", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design", "Shop"), at = `/api/artifacts/${id}`;
  good(await a.call("POST", `${at}/canvas/ops`, { ops: ["A", "B", "C"].map((n, i) => ({ op: "board.add", file: `${n}.dc.html`, entry: { x: i * 500, y: 0, w: 400, h: 800 }, html: `<html><body><img src="assets/p${i}.png">${n}</body></html>` })) }), "boards");
  for (let i = 0; i < 3; i++) good(await a.call("PUT", `${at}/files/assets/p${i}.png`, crypto.randomBytes(5000)), "picture");
  const names = () => [...Object.keys(w.row(id).content.files), ...Object.keys(w.row(id).content.blobs)].filter((f) => f !== "comments.json").sort();
  const before = names(), two = w.newHost();
  w.db.H.wait = (i) => sleep(i.op === "download" ? 60 : 3);
  const open = Promise.all([a.call("GET", `${at}/canvas`, null, two), a.call("GET", at, null, two)]);
  await sleep(25);
  good(await a.call("DELETE", at, null, two), "deleted");
  await two.restore(a.ctx.supabase, a.ctx.user, id);
  await open;
  assert.equal(Object.keys(good(await a.call("GET", `${at}/canvas`, null, two), "opened again").canvas.boards).length, 3);
  good(await a.call("POST", `${at}/comments`, { text: "hello", x: 1, y: 1 }, two), "comment");
  assert.deepEqual(names(), before);
});

test("two people saving a file past 1 MB at the same moment: both edits are in it, and it is stored once", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a), two = w.newHost(), at = `/api/artifacts/${id}/board/ops`;
  good(await a.call("GET", `/api/artifacts/${id}/board`, null, two), "both have it open");
  w.db.H.wait = () => sleep(2 + Math.random() * 8);
  const got = await Promise.all([a.call("POST", at, { ops: [sticky("person's")] }), a.call("POST", at, { ops: [sticky("agent's")] }, two)]);
  for (const r of got) good(r, "saved");
  const held = Object.values(JSON.parse(textIn(w, id, "whiteboard.json")).items).map((x) => x.text).filter(Boolean).sort();
  assert.deepEqual(held, ["agent's", "person's"]);
  const info = w.row(id).content.blobs["whiteboard.json"];
  assert.ok(info.key && !info.twin);
  assert.ok(!w.db.files.has(`ann/${id}/whiteboard.json`), "not under its path too");
  // One stored under both, as it was for a while: put aside by another save, both leave the bucket.
  w.db.files.set(`ann/${id}/whiteboard.json`, w.db.files.get(`ann/${id}/${info.key}`));
  info.twin = true;
  const three = w.newHost();
  w.db.H.wait = async () => {};
  good(await a.call("POST", at, { ops: [sticky("third")] }, three), "once more");
  assert.ok(!w.db.files.has(`ann/${id}/${info.key}`));
  assert.ok(!w.db.files.has(`ann/${id}/whiteboard.json`));
  assert.match(textIn(w, id, "whiteboard.json"), /third/);
});

test("a save whose answer got lost is not called failed, so nobody does it twice", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc"), at = `/api/artifacts/${id}/comments`;
  const said = () => JSON.parse(w.row(id).content.files["comments.json"]).threads.length;
  let n = 0;
  w.db.H.after = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  good(await a.call("POST", at, { text: "Tighten this" }), "said");
  assert.equal(said(), 1);
  n = 0;
  w.db.H.after = (i) => (i.op === "insert" && !n++ ? "TypeError: fetch failed" : null);
  good(await a.call("POST", "/api/artifacts", { type: "doc", title: "New" }), "made");
  assert.equal(w.db.rows.filter((r) => r.title === "New").length, 1);
  // The question whether it arrived gets lost too, twice.
  n = 0; let asked = 0;
  w.db.H.after = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  w.db.H.before = (i) => (n && i.op === "select" && asked++ < 2 ? "TypeError: fetch failed" : null);
  good(await a.call("POST", at, { text: "And this" }), "said");
  assert.equal(said(), 2);
  // One that really didn't arrive still says so, and isn't saved by a later request.
  n = 0;
  w.db.H.after = null;
  w.db.H.before = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  assert.equal((await a.call("POST", at, { text: "Never arrived" })).status, 502);
  good(await a.call("PATCH", `/api/artifacts/${id}`, { title: "Renamed" }), "renamed");
  assert.equal(said(), 2);
});

test("a sheet edited for hours: its versions leave the row, stay readable on another instance, and it goes on saving", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet"), at = `/api/artifacts/${id}`;
  const real = Date.now;
  t.after(() => { Date.now = real; });
  let clock = real();
  Date.now = () => clock;
  const D = globalThis.Date;
  globalThis.Date = class extends D { constructor(...x) { super(...(x.length ? x : [clock])); } static now() { return clock; } };
  t.after(() => { globalThis.Date = D; });
  const cells = (from) => a.call("POST", `${at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: Array.from({ length: 400 }, (_, i) => Array.from({ length: 12 }, (_, j) => `cell ${from + i} ${j} with some words in it`)) }] });
  for (let i = 0; i < 24; i++) { clock += 61000; good(await cells(i), `edit ${i}`); }
  const size = JSON.stringify(w.row(id).content.files).length;
  assert.ok(size < 4 * 1024 * 1024, `the row holds ${size}`);
  assert.ok(Object.keys(w.row(id).content.blobs).filter((f) => f.startsWith(".sheet-history/")).length > 5);
  const two = w.newHost();
  w.db.H.gets = 0;
  good(await a.call("GET", `${at}/sheet`, null, two), "opened");
  assert.equal(w.db.H.gets, 0, "opening fetches no version");
  const versions = good(await a.call("GET", `${at}/versions`, null, two), "versions");
  assert.ok(versions.length >= 24, String(versions.length));
  for (const v of [versions[3], versions.at(-2)]) assert.match(JSON.stringify(good(await a.call("GET", `${at}/versions/${v.id}`, null, two), "a version")), /with some words/);
  good(await a.call("POST", `${at}/versions/${versions.at(-2).id}/restore`, {}, two), "restored");
});

test("what agents changed leaves the row too, and can be taken back on an instance that never opened the render", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc"), at = `/api/artifacts/${id}`;
  const words = (n) => `# Plan ${n}\n\n` + `words of round ${n}. `.repeat(9000);
  good(await a.call("PUT", `${at}/doc/tabs/t1`, { markdown: words(0), base: good(await a.call("GET", `${at}/doc/tabs/t1`), "read").hash }), "the person's");
  const real = Date.now;
  t.after(() => { Date.now = real; });
  for (let i = 1; i <= 10; i++) {
    const later = Date.now() + 90000;
    Date.now = () => later;
    good(await a.call("PUT", `${at}/doc/tabs/t1`, { markdown: words(i), base: good(await a.call("GET", `${at}/doc/tabs/t1`), "read").hash, as: "agent", name: "Bot" }), `agent's ${i}`);
  }
  const { files, blobs } = w.row(id).content;
  assert.ok(JSON.stringify(files).length < 3 * 1024 * 1024, String(JSON.stringify(files).length));
  assert.ok(files[".agent-history/index.json"] && Object.keys(blobs).some((f) => f.startsWith(".agent-history/")));
  const two = w.newHost(), { changes } = good(await a.call("GET", `${at}/agent`, null, two), "the list");
  good(await a.call("GET", `${at}/agent/changes/${changes[0].id}`, null, two), "one change");
  good(await a.call("POST", `${at}/agent/changes/${changes[0].id}/undo`, {}, w.newHost()), "undone");
  assert.match(good(await a.call("GET", `${at}/doc/tabs/t1`, null, two), "read").markdown, /^# Plan 9\n/);
});

test("a render at the size the database takes: said in words, and what it holds stays", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design"), at = `/api/artifacts/${id}/files/`;
  const page = Buffer.from(`<html>${"x".repeat(1000 * 1000)}</html>`);
  let r;
  for (let i = 0; i < 24 && (r = await a.call("PUT", `${at}b${i}.html`, page)).status < 300; i++);
  assert.equal(r.status, 413);
  assert.match(r.body.error, /20 MB/);
  assert.doesNotMatch(r.body.error, /constraint/);
  good(await a.call("GET", `/api/artifacts/${id}/canvas`), "still opens");
});

test("a very busy drawing has a card that fits, and everyone else keeps theirs", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("ben"), id = await a.make("whiteboard");
  const line = (i) => "M0 0 " + Array.from({ length: 60 }, (_, k) => `L${(k * 731 + i * 17) % 1900} ${(k * 1373 + i * 29) % 1400}`).join(" ");
  good(await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 300 }, (_, i) => ({ op: "item.add", item: { kind: "stroke", d: line(i), color: "#112233", x: i, y: i, w: 1900, h: 1400 } })) }), "drawn");
  assert.ok(w.row(id).card?.preview, "a picture");
  const other = await b.make("whiteboard", "Ben's");
  good(await b.call("POST", `/api/artifacts/${other}/board/ops`, { ops: [sticky("hi")] }), "Ben's");
  const listed = good(await b.call("GET", "/api/artifacts"), "Ben's list");
  assert.ok(listed.find((x) => x.id === other).card?.preview);
});

test("a file name the storage server doesn't take is stored under another, and comes back under its own", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design-system"), bytes = crypto.randomBytes(3000);
  const url = `/a/${id}/files/project/assets/${encodeURIComponent("Logo blå [2] 50%.png")}`;
  good(await a.call("PUT", `/api/artifacts/${id}/files/project/assets/${encodeURIComponent("Logo blå [2] 50%.png")}`, bytes), "stored");
  const r = await a.call("GET", url, null, w.newHost());
  assert.equal(r.status, 200);
  assert.ok(bytes.equals(r.body));
  assert.ok(await purgeRow(a.ctx.supabase, "ann", id));
  assert.equal([...w.db.files.keys()].filter((f) => f.startsWith(`ann/${id}/`)).length, 0, "gone with the render");
});

test("a save doesn't put \"last opened\" back to when this instance read the render", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc");
  good(await a.call("POST", `/api/artifacts/${id}/opened`, {}), "opened before");
  const two = w.newHost();
  good(await a.call("GET", `/api/artifacts/${id}`, null, two), "read");
  good(await a.call("POST", `/api/artifacts/${id}/opened`, {}), "opened");
  const at = w.row(id).opened_at;
  assert.ok(at);
  good(await a.call("POST", `/api/artifacts/${id}/comments`, { text: "hello" }, two), "comment");
  assert.equal(w.row(id).opened_at, at);
});

test("two hosts in one process over one temp folder don't clear each other's, and a folder whose process is gone goes", async (t) => {
  const w = hosted(t), a = w.person("ann"), root = path.join(w.tmpRoot, "shared");
  const old = path.join(root, "999999999-00000000");
  fs.mkdirSync(old, { recursive: true });
  const one = w.newHost({ tmpRoot: root }), two = w.newHost({ tmpRoot: root });
  assert.ok(!fs.existsSync(old));
  const { id } = good(await a.call("POST", "/api/artifacts", { type: "doc", title: "Mine" }, one), "made");
  good(await a.call("GET", `/api/artifacts/${id}`, null, two), "the other starts");
  assert.ok(fs.existsSync(path.join(one.people.get("ann").dataDir, "artifacts", id, "artifact.json")));
});

test("the temp folder has an end: renders used longest ago leave it and come back when asked for", async (t) => {
  const w = hosted(t), a = w.person("ann"), ids = [];
  const real = Date.now;
  t.after(() => { Date.now = real; });
  for (let i = 0; i < 5; i++) {
    ids.push(await a.make("doc", `Doc ${i}`));
    good(await a.call("PUT", `/api/artifacts/${ids[i]}/files/assets/p.png`, crypto.randomBytes(400 * 1024)), "picture");
    const later = Date.now() + 40000;
    Date.now = () => later;
  }
  const root = path.join(w.tmpRoot, "0"), dir = path.join(root, fs.readdirSync(root)[0], "ann", "artifacts");
  const held = ids.filter((id) => fs.existsSync(path.join(dir, id)));
  assert.ok(held.length <= 3 && held.includes(ids[4]), held.join());
  assert.equal((await a.call("GET", `/a/${ids[0]}/files/assets/p.png`)).body.length, 400 * 1024);
});

test("a file is read again only when it changed, also when its size and time say it didn't", (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "or-hash-")), f = path.join(dir, "a.txt"), memo = new Map(), keep = { own: [dir] };
  const hashFolder = (...a) => keepTo(keep, () => hashOf(...a));      // the hosts of the tests above keep this process to their folders
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(f, "one");
  const first = hashFolder(dir, memo).get("a.txt"), kept = memo.get("a.txt");
  assert.equal(hashFolder(dir, memo).get("a.txt"), first);
  assert.equal(memo.get("a.txt"), kept, "not read again");
  const { atime, mtime } = fs.statSync(f);
  fs.writeFileSync(f, "two");
  fs.utimesSync(f, atime, mtime);
  assert.notEqual(hashFolder(dir, memo).get("a.txt"), first);
  fs.rmSync(f);
  assert.equal(hashFolder(dir, memo).size, 0);
  assert.equal(memo.size, 0);
});

const texts = (s) => Object.values(JSON.parse(s).items).map((x) => x.text).filter(Boolean).sort();
// The row as code from before the names wrote it: bucket files under their path only.
function oldRow(w, id) { for (const [rel, i] of Object.entries(w.row(id).content.blobs)) { const at = `ann/${id}/${i.key}`; if (i.key) { w.db.files.set(`ann/${id}/${rel}`, w.db.files.get(at)); w.db.files.delete(at); } delete i.key; delete i.twin; } }

test("a big file an older version of the site saved: a save that lost or failed isn't in it", async (t) => {
  const w = hosted(t), a = w.person("ann");
  let id = await bigBoard(a);
  oldRow(w, id);
  const one = w.newHost(), two = w.newHost(), op = { ops: [sticky("X")], batch: "batch-000001" };
  for (const h of [one, two]) good(await a.call("GET", `/api/artifacts/${id}/board`, null, h), "open");
  let n = 0;
  w.db.H.wait = async (i) => { if (i.op === "update" && i.values.content?.blobs["whiteboard.json"]?.key && !n++) await sleep(400); };
  const p = a.call("POST", `/api/artifacts/${id}/board/ops`, op, one);
  await sleep(120);
  good(await a.call("POST", `/api/artifacts/${id}/comments`, { text: "hello", x: 1, y: 1 }, two), "a comment meanwhile");
  good(await p, "the sticky");
  assert.deepEqual(texts(textIn(w, id, "whiteboard.json")), ["X"]);
  w.db.H.wait = async () => {};

  id = await bigBoard(a);
  oldRow(w, id);
  n = 0; w.db.H.before = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  assert.equal((await a.call("POST", `/api/artifacts/${id}/board/ops`, op, one)).status, 502);
  assert.deepEqual(texts(textIn(w, id, "whiteboard.json")), []);
  good(await a.call("POST", `/api/artifacts/${id}/board/ops`, op, one), "again");
  assert.deepEqual(texts(textIn(w, id, "whiteboard.json")), ["X"]);
});

test("a save the database refuses takes the new copy of a big file out of the bucket again", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a), own = () => [...w.db.files.keys()].filter((k) => k.includes("/.blobs/")).sort(), before = own();
  const real = a.ctx.supabase.from;
  a.ctx.supabase.from = (...x) => { const q = real(...x), then = q.then, up = q.update; let mine = false; q.update = (v) => { mine = !!v.content; return up(v); }; q.then = (ok, no) => (mine ? Promise.resolve({ data: null, error: { message: "no", code: "23514" } }).then(ok, no) : then(ok, no)); return q; };
  for (let k = 0; k < 2; k++) assert.equal((await a.call("POST", `/api/artifacts/${id}/board/ops`, { ops: [sticky("x")] })).status, 502);
  assert.deepEqual(own(), before);
});

test("a download that breaks off: the render opens, and what comes late never lands on newer work", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a), at = `/api/artifacts/${id}`, one = w.newHost(), two = w.newHost();
  good(await a.call("PUT", `${at}/files/assets/p.png`, crypto.randomBytes(4000), one), "a picture");
  const st = a.ctx.supabase.storage, real = st.from();
  let n = 0, m = 0;
  // the storage client throws when the connection is cut inside a file
  a.ctx.supabase.storage = { from: () => ({ ...real, download: async (p) => {
    if (p.endsWith("p.png") && !n++) throw new TypeError("terminated");
    if (p.includes(".blobs/") && !m++) { const r = await real.download(p); await sleep(300); return r; }
    return real.download(p);
  } }) };
  good(await a.call("GET", `${at}/board`, null, two), "open");
  a.ctx.supabase.storage = st;
  good(await a.call("POST", `${at}/board/ops`, { ops: [sticky("Ben's")] }, one), "saved on one");
  good(await a.call("GET", `${at}/board`, null, two), "open again");
  await sleep(400);
  good(await a.call("POST", `${at}/board/ops`, { ops: [sticky("Ann's")] }, two), "saved on two");
  assert.deepEqual(texts(textIn(w, id, "whiteboard.json")), ["Ann's", "Ben's"]);
});

test("an answer that got lost is found though somebody saved after it", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("doc"), at = `/api/artifacts/${id}/comments`, one = w.newHost(), two = w.newHost();
  for (const h of [one, two]) good(await a.call("GET", `/api/artifacts/${id}`, null, h), "open");
  let n = 0; w.db.H.after = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  const p = a.call("POST", at, { text: "Tighten this" }, one);
  await until(() => n, "the save");
  good(await a.call("POST", at, { text: "other" }, two), "other");
  good(await p, "the first");
  good(await a.call("POST", at, { text: "third" }, one), "third");
  assert.deepEqual(JSON.parse(w.row(id).content.files["comments.json"]).threads.map((x) => x.messages[0].text), ["Tighten this", "other", "third"]);
  for (let k = 0; k < 25; k++) good(await a.call("POST", at, { text: `c${k}` }, one), "more");
  assert.equal(w.row(id).content.saves.length, 20, "a few marks are kept, not all");
});
const until = async (ok, what) => { for (const end = Date.now() + 3000; !ok();) { if (Date.now() > end) assert.fail(`still waiting for ${what}`); await sleep(5); } };

test("two renders that name each other don't wait for each other", async (t) => {
  const w = hosted(t), a = w.person("ann"), x = await a.make("design-system"), y = await a.make("design-system");
  w.db.H.wait = () => sleep(5);
  const link = (id, to) => a.call("PATCH", `/api/artifacts/${id}`, { designSystem: to });
  assert.ok(await Promise.race([Promise.all([link(x, y), link(y, x)]), sleep(3000)]), "answered");
  good(await a.call("GET", `/api/artifacts/${x}`), "and opens after");
});

test("names with a ? get a file of their own, and one that is too long is refused instead of gone at the next save", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design"), at = `/api/artifacts/${id}/files/`;
  for (const n of ["Ready?.png", "Ready? dark.png"]) good(await a.call("PUT", `${at}assets/${encodeURIComponent(n)}`, crypto.randomBytes(50)), n);
  assert.ok([...w.db.files.keys()].every((k) => !k.includes("?")), "the storage client cuts a name off there");
  const r = await a.call("PUT", `${at}${Array.from({ length: 9 }, () => "long".repeat(15)).join("/")}.txt`, Buffer.from("x"));
  assert.ok(r.status === 400, `${r.status} ${JSON.stringify(r.body)}`);
  assert.equal(Object.keys(w.row(id).content.files).filter((f) => /longlong/.test(f)).length, 0);
});

test("an old version's list or one of its files doesn't come down: nothing of the history goes, and no half of it is put back", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design"), at = `/api/artifacts/${id}`, D = Date;
  let skew = 0;
  t.after(() => { globalThis.Date = D; });
  globalThis.Date = class extends D { constructor(...x) { super(...(x.length ? x : [D.now() + skew])); } static now() { return D.now() + skew; } };
  const big = (s) => `<html><body>${s}${"x".repeat(900000)}</body></html>`, ops = async (list, h) => good(await a.call("POST", `${at}/canvas/ops`, { ops: list }, h), "ops");
  await ops(["A", "B"].map((n, i) => ({ op: "board.add", file: `${n}.dc.html`, entry: { x: i * 500, y: 0, w: 400, h: 800 }, html: big(`${n} round 1`) })));
  for (let k = 2; k < 6; k++) { skew += 90000; await ops(["A", "B"].map((n) => ({ op: "board.html", file: `${n}.dc.html`, html: big(`${n} round ${k}`) }))); }
  const held = () => [...w.db.files.values()].map((b) => /[AB] round \d/.exec(b.toString("latin1"))?.[0]).filter(Boolean).sort().join();
  const row = () => w.row(id).content, where = (rel) => `ann/${id}/${row().blobs[rel].key || rel}`, before = held();
  const blobOf = (s) => Object.keys(row().blobs).find((f) => /\.versions\/blobs/.test(f) && w.db.files.get(where(f)).includes(s));
  const b3 = blobOf("B round 3"), list = Object.keys(row().blobs).find((f) => /\.versions\/v.*json$/.test(f) && w.db.files.get(where(f)).includes(path.basename(b3))), v3 = path.basename(list, ".json");
  const move = (x, h) => ops([{ op: "board.update", file: "A.dc.html", set: { x } }], h);
  skew += 90000; await move(50);
  const fail = (rel) => { const no = where(rel); w.db.H.before = (i) => (i.op === "download" && (i.p === no || i.p.endsWith(`/${rel}`)) ? "fetch failed" : null); };
  fail(list);
  await move(0, w.newHost());      // back within the minute: that version goes, and what only it named
  w.db.H.before = null;
  assert.equal(held(), before);
  fail(b3);
  const r = await a.call("POST", `${at}/versions/${v3}/restore`, {}, w.newHost());
  assert.equal(r.status, 503, JSON.stringify(r.body).slice(0, 200));
  assert.match(row().files["project/A.dc.html"], /A round 5/);
  w.db.H.before = null;
  good(await a.call("POST", `${at}/versions/${v3}/restore`, {}, w.newHost()), "restored");
  for (const n of ["A", "B"]) assert.match(row().files[`project/${n}.dc.html`], new RegExp(`${n} round 3`));
});

test("a dashboard asked for its rows while its sheet is read again gets them, not none", async (t) => {
  const w = hosted(t), a = w.person("ann"), s = await a.make("sheet"), d = await a.make("data");
  const vals = (k) => Array.from({ length: 800 }, (_, i) => Array.from({ length: 12 }, (_, j) => `${k} row ${i} col ${j} ${"words ".repeat(9)}`));
  for (let b = 0; b < 3; b++) good(await a.call("POST", `/api/artifacts/${s}/sheet/ops`, { ops: [{ op: "cells.set", at: `A${1 + b * 800}`, values: vals(b) }] }), "cells");
  good(await a.call("POST", `/api/artifacts/${d}/dash/write`, { writes: [{ op: "set", path: "datasets/x", data: { title: "X", source: { kind: "sheet", artifact: s, range: "A1:C5" } } }] }), "source");
  const two = w.newHost(), rows = () => a.call("POST", `/api/artifacts/${d}/dash/source/x`, {}, two);
  assert.equal(good(await rows(), "alone").rows.length, 4);
  w.db.H.wait = (i) => sleep(i.op === "update" && i.values.content?.files["project/dash/meta.json"] ? 900 : i.op === "download" ? 700 : 2);
  const busy = a.call("POST", `/api/artifacts/${d}/dash/write`, { writes: [{ op: "set", path: "data/notes/n1", data: { t: 1 } }] }, two);
  await sleep(250);
  const waits = rows();
  await sleep(100);
  good(await a.call("POST", `/api/artifacts/${s}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["edited"]] }] }), "edited on the other instance");
  const next = a.call("GET", `/api/artifacts/${s}/sheet`, null, two);
  assert.equal(good(await waits, "the one that waited").rows.length, 4);
  await busy; await next;
});

test("pictures from other designs: one whose design is broken or busy fails or waits by itself", async (t) => {
  const w = hosted(t), a = w.person("ann"), [x, y, page] = [await a.make("design", "X"), await a.make("design", "Y"), await a.make("design", "Page")];
  const hex = () => crypto.randomBytes(16).toString("hex"), [inX, inY] = [hex(), hex()], at = (n) => `/a/${page}/files/assets/${n}.png`;
  for (const [d, n] of [[x, inX], [y, inY]]) good(await a.call("PUT", `/api/artifacts/${d}/files/assets/${n}.png`, crypto.randomBytes(500)), "picture");
  const two = w.newHost();
  for (const d of [x, page]) good(await a.call("GET", `/api/artifacts/${d}`, null, two), "open");
  const late = hex();
  w.db.H.wait = (i) => (i.op === "upload" && i.size === 3333 ? sleep(1500) : null);
  const busy = a.call("PUT", `/api/artifacts/${x}/files/assets/new.png`, crypto.randomBytes(3333), two);
  await sleep(80);
  good(await a.call("PUT", `/api/artifacts/${x}/files/assets/${late}.png`, crypto.randomBytes(500)), "one more");
  const order = [], slow = a.call("GET", at(late), null, two).then((r) => { order.push("in X"); return r; });
  await sleep(100);
  assert.equal((await a.call("GET", at(inY), null, two).then((r) => { order.push("in Y"); return r; })).status, 200);
  assert.equal((await slow).status, 200);
  assert.deepEqual(order, ["in Y", "in X"]);
  await busy;
  w.db.H.wait = async () => {};

  good(await a.call("PUT", `/api/artifacts/${x}/files/project/Big.dc.html`, Buffer.from(`<html>${"x".repeat(1100000)}</html>`)), "a big board");
  w.db.H.before = (i) => (i.op === "download" && i.p.includes(`/${x}/`) && !i.p.endsWith(".png") ? "gone" : null);
  const three = w.newHost(), got = await Promise.all([inX, inY].map((n) => a.call("GET", at(n), null, three)));
  assert.deepEqual(got.map((r) => r.status), [503, 200]);
  w.db.H.before = null;
  assert.equal((await a.call("GET", at(inX), null, three)).status, 200, "not taken for one nobody has");
});

test("a file with a name nearly too long can be replaced and deleted, and an upload that fails takes the others' files with it", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("design"), seg = "f".repeat(120), u = `/api/artifacts/${id}/files/assets/${seg}/${seg}/${seg}/pic.png`;
  good(await a.call("PUT", u, crypto.randomBytes(50)), "put");
  good(await a.call("PUT", u, crypto.randomBytes(51)), "replaced");
  good(await a.call("DELETE", u), "deleted");
  const two = w.newHost({ hashedFiles: true });
  good(await a.call("GET", `/api/artifacts/${id}`, null, two), "open");
  const before = w.db.files.size;
  let n = 0, m = 0;
  w.db.H.wait = (i) => (i.op === "upload" ? sleep(20 + 60 * n++) : null);
  w.db.H.before = (i) => (i.op === "upload" && !m++ ? "cut" : null);
  const r = await a.call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [1, 2, 3].map((k) => ({ op: "board.add", file: `B${k}.dc.html`, entry: { x: k * 500, y: 0, w: 400, h: 800 }, html: `<html>${k}${"x".repeat(1100000)}</html>` })) }, two);
  assert.equal(r.status, 502);
  await sleep(300);
  assert.equal(w.db.files.size, before);
});

test("a sheet made on the site goes by the clock of the person who makes it, from the button and from the page's own call", async (t) => {
  const w = hosted(t), a = w.person("ann"), zone = (id) => JSON.parse(w.row(id).content.files["project/sheet.json"]).timeZone;
  const called = good(await a.call("POST", "/api/artifacts", { type: "sheet", title: "Called", timeZone: "Pacific/Auckland" }), "made");
  assert.equal(zone(called.id), "Pacific/Auckland");
  const pressed = await w.host().create(a.ctx.supabase, a.ctx.user, { kind: "sheet", title: "Pressed", timeZone: "America/Lima" });
  assert.equal(zone(pressed.id), "America/Lima");
  // one that is no zone is left out, not kept as it is
  const odd = good(await a.call("POST", "/api/artifacts", { type: "sheet", title: "Odd", timeZone: "Mars/Olympus" }), "made");
  assert.notEqual(zone(odd.id), "Mars/Olympus");
});
