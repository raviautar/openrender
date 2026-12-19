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
const { hashFolder, purgeRow } = await import("../site/lib/supabase/host.mjs");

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

test("two people saving a file past 1 MB at the same moment: both edits are in it, also for code from before the names", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await bigBoard(a), two = w.newHost(), at = `/api/artifacts/${id}/board/ops`;
  good(await a.call("GET", `/api/artifacts/${id}/board`, null, two), "both have it open");
  w.db.H.wait = () => sleep(2 + Math.random() * 8);
  const got = await Promise.all([a.call("POST", at, { ops: [sticky("person's")] }), a.call("POST", at, { ops: [sticky("agent's")] }, two)]);
  for (const r of got) good(r, "saved");
  const held = Object.values(JSON.parse(textIn(w, id, "whiteboard.json")).items).map((x) => x.text).filter(Boolean).sort();
  assert.deepEqual(held, ["agent's", "person's"]);
  const info = w.row(id).content.blobs["whiteboard.json"];
  assert.ok(info.key && info.twin);
  assert.ok(w.db.files.has(`ann/${id}/whiteboard.json`), "under its path too");
  // Put aside by another save, its old copy leaves the bucket; the path stays while the render has the file.
  w.db.H.wait = async () => {};
  good(await a.call("POST", at, { ops: [sticky("third")] }), "once more");
  assert.ok(!w.db.files.has(`ann/${id}/${info.key}`));
  assert.ok(w.db.files.has(`ann/${id}/whiteboard.json`));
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
  // One that really didn't arrive still says so, and isn't saved by a later request.
  n = 0;
  w.db.H.after = null;
  w.db.H.before = (i) => (i.op === "update" && i.values.content && !n++ ? "TypeError: fetch failed" : null);
  assert.equal((await a.call("POST", at, { text: "Never arrived" })).status, 502);
  good(await a.call("PATCH", `/api/artifacts/${id}`, { title: "Renamed" }), "renamed");
  assert.equal(said(), 1);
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
  const dir = fs.mkdtempSync(path.join(process.env.TMPDIR || "/tmp", "or-hash-")), f = path.join(dir, "a.txt"), memo = new Map();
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
