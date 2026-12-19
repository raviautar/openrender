// Copying a laptop's renders to the hosted site (site/scripts/import-lib.mjs and import-local.mjs), with made-up renders and
// the stand-in for the database. Nothing here opens a real data folder or a real site.

import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { importRenders, mergeActivity, readLaptop } from "../site/scripts/import-lib.mjs";

const DAY = 86400000;
const bin = (n, fill = 0) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0]), Buffer.alloc(n, fill)]);
const SECRET = "Grandmother's recipe";   // stands for every title, file name and word the output mustn't show

// A laptop: put(path, content) under its data folder, art(id, kind, meta, files), and a picture of every byte and time in it.
function laptop(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "or-import-")), data = path.join(root, "data"), canvases = path.join(root, "canvases");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(data, "artifacts"), { recursive: true }); fs.mkdirSync(canvases);
  const put = (rel, v, base = data) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.isBuffer(v) || typeof v === "string" ? v : JSON.stringify(v)); };
  const art = (id, type, meta = {}, files = {}, at = `artifacts/${id}`) => {
    put(`${at}/artifact.json`, { id, type, title: `${SECRET} ${id}`, createdAt: "2026-11-01T10:00:00.000Z", updatedAt: "2026-11-02T10:00:00.000Z", pinned: false, ...meta });
    for (const [rel, v] of Object.entries(files)) put(`${at}/${rel}`, v);
  };
  const shot = () => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name), s = fs.lstatSync(f); out.push([f, s.mtimeMs, s.size, e.isFile() ? crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex") : ""]); if (e.isDirectory()) walk(f); } }; walk(root); return JSON.stringify(out); };
  return { root, data, canvases, put, art, shot, read: (o = {}) => readLaptop({ data, canvases, ...o }) };
}
const BOARD = { schemaVersion: 1, boards: [], sections: [] };
const design = (extra = {}) => ({ "project/canvas.json": BOARD, ...extra });

// One run against the stand-in, with the state a run before left.
const copier = (w, l, owner = "ann") => {
  const state = { renders: {} };
  const run = (o = {}) => importRenders({ supabase: w.db.client(null), owner, laptop: l.read(), state, wait: 0, ...o });
  return { state, dry: run, copy: (o = {}) => run({ copy: true, ...o }) };
};
const what = (r) => Object.fromEntries(r.done.map((x) => [x.id, x.what]));
const why = (r, id) => r.done.find((x) => x.id === id).why;
const right = (r) => { assert.deepEqual(r.check.wrong, []); assert.equal(r.done.some((x) => x.what === "failed"), false, JSON.stringify(r.done)); return r; };

test("looking writes nothing and names every render, what stays behind and why", async (t) => {
  const w = hosted(t), l = laptop(t), now = Date.now();
  l.art("d1", "design", { folder: "f1", archivedAt: "2026-11-03T10:00:00Z" }, design({ "project/assets/a.png": bin(10) }));
  l.art("dash", "data", {}, { "index.html": "<p>hi", ".runtime/storage/shared/1.json": "{}", "dash.json": { sources: { s: { kind: "sqlite", file: "x.db" } } } });
  l.art("game", "code", {}, { "src/App.jsx": "x", ".runtime/storage/shared/1.json": "{}" });
  l.art("odd", "hologram");
  l.put("artifacts/broken/artifact.json", "{");
  l.put("artifacts/bad id/artifact.json", {});
  l.art("gone", "doc", {}, { "doc.json": {} }, `trash/gone-${now - DAY}`);
  l.art("gone", "doc", {}, { "doc.json": {} }, `trash/gone-${now - 3 * DAY}`);
  l.art("old", "doc", {}, {}, `trash/old-${now - 31 * DAY}`);
  l.put("pull/project/canvas.json", BOARD, l.canvases); l.put("pull/source.json", { title: SECRET, url: "https://example.invalid/x" }, l.canvases);
  l.put("overlay/pull/comments.json", { threads: [{}, {}] });
  l.put("folders.json", { folders: [{ id: "f1", name: SECRET }] }); l.put("defaults.json", { designSystem: "brand" }); l.put("runtime/mcp-servers.json", {});
  fs.symlinkSync(path.join(l.root, "elsewhere"), path.join(l.data, "artifacts/d1/project/link"));
  const before = l.shot(), c = copier(w, l);
  const r = await c.dry({ save: () => assert.fail("looking noted something") });
  assert.equal(l.shot(), before, "the laptop's folder was touched");
  assert.equal(w.db.rows.length + w.db.files.size, 0); assert.deepEqual(c.state, { renders: {} }); assert.equal(r.check, null);
  assert.ok(w.db.calls.every((x) => x.op === "select"));

  const by = (id) => r.done.filter((x) => x.id === id), of = (id) => by(id)[0];
  assert.equal(of("d1").what, "new"); assert.equal(of("d1").files, 3);
  for (const re of [/folder it is in/, /archived/, /1 link to a file elsewhere/]) assert.ok(of("d1").notes.some((n) => re.test(n)), String(re));
  for (const re of [/saved between visits/, /database file/]) assert.ok(of("dash").notes.some((n) => re.test(n)), String(re));
  assert.match(of("game").why, /code renders aren't on the site yet, nor what it saved/); assert.equal(of("game").kind, "code");
  assert.match(of("odd").why, /doesn't know this kind/); assert.match(of("broken").why, /can't be read/);
  assert.match(by(null)[0].why, /isn't an id/);
  assert.deepEqual(by("gone").map((x) => [x.what, !!x.deletedAt]).sort(), [["left", true], ["new", true]]); assert.match(by("gone").find((x) => x.what === "left").why, /older deleted copy/);
  assert.match(of("old").why, /more than 30 days ago/); assert.equal(of("old").kind, "doc");
  assert.ok(of("pull").notes.some((n) => /its comments \(2 threads\)/.test(n)));
  l.put("mystery/x", "x");
  assert.equal(l.read().apart.length, 4); assert.match(l.read({ canvases: null, trash: false }).apart.join("\n"), /the trash \(3 renders\)[^]*--canvases/);
  const said = JSON.stringify([r.done.map(({ title, ...x }) => x), l.read().apart]);
  assert.ok(!/recipe|a\.png|canvas\.json/.test(said), said);
  // Without the site it answers the same.
  assert.deepEqual(what(await importRenders({ laptop: l.read() })), what(r));
});

test("what was copied opens on the site, the second run does nothing, and the laptop is only read", async (t) => {
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), l = laptop(t), pic = bin(5000, 7), long = "x".repeat(1200000);
  l.art("d1", "design", { pinned: true, openedAt: "2026-11-05T10:00:00.000Z" }, design({ "project/assets/ünï.png": pic, "project/assets/a.png": pic, "project/big.txt": long }));
  l.art("gone", "design", {}, design(), `trash/gone-${Date.now() - DAY}`);
  l.put("pull/project/canvas.json", BOARD, l.canvases); l.put("pull/source.json", { title: "Pulled", url: "https://example.invalid/x" }, l.canvases);
  l.put("activity/d1.json", { views: 4, days: { "2026-11-02": 4 }, viewers: { me: { name: "Me", views: 4, first: "2026-11-02", last: "2026-11-03" } } });
  const before = l.shot(), c = copier(w, l), r = right(await c.copy());
  assert.deepEqual(what(r), { d1: "new", gone: "new", pull: "new" }); assert.deepEqual(r.check, { same: 3, left: 0, wrong: [], more: 0 });
  assert.equal(l.shot(), before);
  const row = w.row("d1");
  assert.deepEqual([row.owner_id, row.pinned, row.activity.views, row.opened_at], ["ann", true, 4, "2026-11-05T10:00:00.000Z"]);
  assert.ok([...w.db.files.keys()].every((f) => f.startsWith("ann/")));
  assert.equal((await ann.call("GET", "/api/artifacts/d1")).body.title, `${SECRET} d1`);
  assert.ok(Buffer.from((await ann.call("GET", "/api/artifacts/d1")).body ? w.db.files.get("ann/d1/project/assets/a.png") : "").equals(pic));
  assert.equal((await bob.call("GET", "/api/artifacts/d1")).status, 404);
  assert.ok(w.row("gone").deleted_at);

  const rows = JSON.stringify(w.db.rows), n = w.db.calls.length;
  assert.deepEqual(what(right(await c.copy())), { d1: "same", gone: "same", pull: "same" });
  assert.equal(JSON.stringify(w.db.rows), rows); assert.ok(w.db.calls.slice(n).every((x) => x.op === "select"));
  // Opened on the laptop: no change. Without its notes: still the same.
  l.art("d1", "design", { pinned: true, openedAt: "2026-12-05T10:00:00.000Z" });
  assert.equal(what(right(await c.copy())).d1, "same");
  assert.equal(what(right(await copier(w, l).copy())).d1, "same");
  assert.equal(JSON.stringify(w.db.rows), rows);
});

test("a render changed on the laptop is brought up to date, and what the page has open stays whole", async (t) => {
  const w = hosted(t), ann = w.person("ann"), l = laptop(t), c = copier(w, l);
  l.art("d1", "design", {}, design({ "project/assets/a.png": bin(100, 1), "project/assets/b.png": bin(100, 2), "project/assets/ü.png": bin(9, 3) }));
  right(await c.copy());
  l.put("artifacts/d1/project/assets/a.png", bin(200, 4)); l.put("artifacts/d1/project/note.md", "new"); fs.rmSync(path.join(l.data, "artifacts/d1/project/assets/b.png"));
  // While the new files are on their way, the row and the files it names are what they were.
  w.db.H.wait = async (i) => { if (i.op === "update" && i.values.content) assert.equal(w.db.files.get("ann/d1/project/assets/a.png").length, 105); };
  const rev = w.row("d1").rev, r = right(await c.copy());
  assert.equal(what(r).d1, "update"); assert.equal(r.check.same, 1); assert.equal(w.row("d1").rev, rev + 1);
  assert.equal(w.row("d1").content.files["project/note.md"], "new");
  const { key, twin } = w.row("d1").content.blobs["project/assets/a.png"];
  assert.ok(twin); assert.equal(w.db.files.get(`ann/d1/${key}`).length, 205); assert.equal(w.db.files.get("ann/d1/project/assets/a.png").length, 205);
  assert.equal(w.db.files.has("ann/d1/project/assets/b.png"), false);
  assert.equal((await ann.call("GET", "/api/artifacts/d1")).status, 200);
});

test("what was changed on the site since stays, unless told for that one render", async (t) => {
  const w = hosted(t), ann = w.person("ann"), l = laptop(t), c = copier(w, l);
  for (const id of ["d1", "d2", "d3", "d4", "d5"]) l.art(id, "design", {}, design());
  right(await c.copy());
  assert.equal((await ann.call("PATCH", "/api/artifacts/d1", { title: "Mine" })).status, 200);
  assert.equal((await ann.call("PATCH", "/api/artifacts/d2", { title: "Mine too" })).status, 200);
  assert.equal((await ann.call("DELETE", "/api/artifacts/d3")).status, 200);
  assert.equal((await ann.call("DELETE", "/api/artifacts/d4")).status, 200);
  w.db.rows.splice(w.db.rows.findIndex((r) => r.id === "d4"), 1);   // cleared for good
  for (const id of ["d2", "d5"]) l.put(`artifacts/${id}/project/more.md`, "more");
  const rows = JSON.stringify(w.db.rows.filter((r) => r.id !== "d5")), look = await c.dry(), r = right(await c.copy());
  for (const x of [look, r]) assert.deepEqual(what(x), { d1: "left", d2: "left", d3: "left", d4: "left", d5: "update" });
  assert.match(why(r, "d1"), /changed on the site since$/); assert.match(why(r, "d2"), /and on the computer too/); assert.match(why(r, "d3"), /changed on the site/); assert.match(why(r, "d4"), /deleted for good/);
  assert.equal(JSON.stringify(w.db.rows.filter((x) => x.id !== "d5")), rows); assert.equal(r.check.left, 4);
  const told = right(await c.copy({ over: ["d2", "d4"] }));
  assert.deepEqual(what(told), { d1: "left", d2: "update", d3: "left", d4: "new", d5: "same" });
  assert.equal(w.row("d2").title, `${SECRET} d2`); assert.equal(w.row("d1").title, "Mine");
  assert.equal(what(right(await c.copy())).d2, "same");
  // Without the notes of a run before, anything different is left.
  l.put("artifacts/d5/project/more.md", "even more");
  assert.match(why(await copier(w, l).copy(), "d5"), /doesn't know who changed it/);
});

test("a render edited on the site in the very moment it is copied keeps that edit", async (t) => {
  const w = hosted(t), l = laptop(t), c = copier(w, l);
  l.art("d1", "design", {}, design({ "project/assets/a.png": bin(10) }));
  right(await c.copy());
  l.put("artifacts/d1/project/assets/a.png", bin(20));
  w.db.H.before = (i) => { if (i.op === "update" && i.values.content) { const r = w.row("d1"); r.rev++; r.title = "Edited now"; w.db.H.before = null; } };
  const r = await c.copy();
  assert.equal(what(r).d1, "left"); assert.match(why(r, "d1"), /while it was being copied/);
  assert.equal(w.row("d1").title, "Edited now"); assert.equal(w.db.files.get("ann/d1/project/assets/a.png").length, 15);
  assert.equal(w.db.files.size, 1, "the new file stayed behind in the bucket");
});

test("another person's render with the same id is left alone, also when told to write over", async (t) => {
  const w = hosted(t), bob = w.person("bob"), id = await bob.make("design", "Bob's"), l = laptop(t), c = copier(w, l);
  l.art(id, "design", {}, design({ "project/assets/a.png": bin(10) }));
  const rows = JSON.stringify(w.db.rows), files = w.db.files.size;
  for (const over of [[], [id]]) { const r = await c.copy({ over }); assert.equal(what(r)[id], "left"); assert.match(why(r, id), /another account/); }
  // Made by somebody else between the look and the write.
  const none = w.db.client(null), blind = { storage: none.storage, from: () => { const q = none.from("renders"), may = q.maybeSingle; q.maybeSingle = () => { may(); const then = q.then; if (looks++ === 0) q.then = (ok) => then(() => ok({ data: null, error: null })); return q; }; return q; } };
  let looks = 0;
  const r = await importRenders({ supabase: blind, owner: "ann", laptop: l.read(), copy: true, wait: 0 });
  assert.equal(what(r)[id], "failed");
  assert.equal(JSON.stringify(w.db.rows), rows); assert.equal(w.db.files.size, files);
});

test("a render that doesn't fit or fails is named, and the rest goes on", async (t) => {
  const w = hosted(t), l = laptop(t), c = copier(w, l);
  const pages = Object.fromEntries(Array.from({ length: 22 }, (_, i) => [`project/p${i}.html`, "é".repeat(500000)]));
  l.art("a-text", "design", {}, design(pages)); l.art("b-file", "design", {}, design({ "project/film.mp4": bin(50 * 1024 * 1024 + 1) }));
  l.art("c-no", "design", {}, design({ "project/no.png": bin(10) })); l.art("d-fine", "design", {}, design());
  w.db.H.before = (i) => (i.op === "upload" && i.p.includes("no.png") ? { statusCode: "400", message: "project/no.png is refused" } : null);
  const look = await c.dry(), r = await c.copy();
  assert.deepEqual(what(look), { "a-text": "left", "b-file": "left", "c-no": "new", "d-fine": "new" });
  assert.deepEqual(what(r), { "a-text": "left", "b-file": "left", "c-no": "failed", "d-fine": "new" });
  assert.match(why(r, "a-text"), /doesn't fit: 21 MB of text/); assert.match(why(r, "b-file"), /doesn't fit: 1 file over 50 MB/);
  assert.match(why(r, "c-no"), /^a file couldn't be stored \(400\)$/);
  assert.deepEqual([r.check.same, r.check.left, r.check.wrong.map((x) => x.id)], [1, 2, ["c-no"]]);
  w.db.H.before = null;
  assert.equal(what(await c.copy())["c-no"], "new");
});

test("old versions go to the bucket once there is much of them, as the site keeps them", async (t) => {
  const w = hosted(t), l = laptop(t), c = copier(w, l);
  l.art("d1", "design", {}, design(Object.fromEntries(Array.from({ length: 4 }, (_, i) => [`project/.versions/v${i}/canvas.json`, String(i).repeat(700000)]))));
  right(await c.copy());
  const { files, blobs } = w.row("d1").content;
  assert.equal(Object.keys(blobs).length, 4); assert.ok(files["project/canvas.json"]); assert.equal(w.db.files.size, 4);
  assert.equal(what(right(await copier(w, l).copy())).d1, "same");
});

test("stopped or cut off anywhere, the next run goes on and ends the same", async (t) => {
  const make = () => { const l = laptop(t); for (const id of ["d1", "d2", "d3"]) l.art(id, "design", {}, design({ "project/assets/a.png": bin(10, 1) })); return l; };
  const step2 = (l) => { for (const id of ["d1", "d2", "d3"]) { l.put(`artifacts/${id}/project/assets/a.png`, bin(20, 2)); l.put(`artifacts/${id}/project/assets/b.png`, bin(5, 5)); } };
  // Asked to stop: the render being copied is finished, the rest waits.
  { const w = hosted(t), l = make(), c = copier(w, l); let n = 0;
    const r = await c.copy({ stop: () => n++ >= 1 });
    assert.deepEqual(what(r), { d1: "new", d2: "waiting", d3: "waiting" }); assert.match(r.stopped, /as asked/); assert.equal(r.check.wrong.length, 2);
    assert.deepEqual(what(right(await c.copy())), { d1: "same", d2: "new", d3: "new" }); }
  // Killed at each write in turn: what the run did up to there stays, its notes as last saved.
  for (let cut = 0, more = true; more; cut++) {
    const w = hosted(t), l = make(), state = { renders: {} }; let saved = JSON.stringify(state), writes = 0;
    const run = () => importRenders({ supabase: w.db.client(null), owner: "ann", laptop: l.read(), state: JSON.parse(saved), save: (s) => { saved = JSON.stringify(s); }, copy: true, wait: 0 });
    right(await run()); step2(l);
    const dead = new Promise((ok) => { w.db.H.wait = (i) => (i.op !== "select" && i.op !== "list" && writes++ >= cut ? (ok("dead"), new Promise(() => {})) : undefined); });
    more = (await Promise.race([run(), dead])) === "dead";
    w.db.H.wait = async () => {};
    const r = right(await run());
    assert.equal(r.check.same, 3, `cut at ${cut}`); assert.ok(r.done.every((x) => x.what !== "left"), `cut at ${cut}: ${JSON.stringify(what(r))}`);
    for (const id of ["d1", "d2", "d3"]) assert.equal(w.db.files.get(`ann/${id}/project/assets/a.png`).length, 25, `cut at ${cut}`);
    assert.deepEqual(what(await run()), { d1: "same", d2: "same", d3: "same" });
  }
});

test("an answer that got lost is no failure, and a site that is gone ends the run", async (t) => {
  const w = hosted(t), l = laptop(t), c = copier(w, l);
  for (const id of ["d1", "d2", "d3", "d4", "d5"]) l.art(id, "design", {}, design());
  const lost = new Set();
  w.db.H.after = (i) => { if (i.values?.content && !lost.has(`${i.op}${i.values.title}`)) { lost.add(`${i.op}${i.values.title}`); return "fetch failed"; } };
  assert.equal(right(await c.copy()).check.same, 5);
  l.put("artifacts/d1/project/x.md", "x");
  const r = right(await c.copy()); assert.equal(what(r).d1, "update"); assert.equal(r.check.same, 5); assert.equal(lost.size, 6);
  for (const id of ["d1", "d2", "d3", "d4", "d5"]) l.put(`artifacts/${id}/project/y.md`, "y");
  w.db.H.after = null; let on = false; w.db.H.before = (i) => (on ||= i.values ? true : false) && "fetch failed";
  const gone = await c.copy();
  assert.deepEqual(Object.values(what(gone)), ["failed", "failed", "failed", "waiting", "waiting"]); assert.match(gone.stopped, /doesn't answer/); assert.equal(gone.check, null);
  w.db.H.before = null;
  assert.equal(right(await c.copy()).check.same, 5);
});

test("at the end the site is read again: a file that isn't there is told", async (t) => {
  const w = hosted(t), l = laptop(t), c = copier(w, l);
  l.art("d1", "design", {}, design({ "project/assets/a.png": bin(10) })); l.art("d2", "design", {}, design());
  right(await c.copy()); w.db.files.clear(); await w.person("ann").make("design", "Only on the site");
  const r = await c.copy();
  assert.deepEqual(r.check, { same: 1, left: 0, wrong: [{ id: "d1", kind: "design", why: "1 file missing on the site" }], more: 1 });
  // Told for that render, its files go there again.
  assert.deepEqual(right(await c.copy({ over: ["d1"] })).check.wrong, []);
});

test("views: the larger number of the two stays, and a second time changes nothing", () => {
  const site = { views: 9, days: { a: 2, b: 5 }, viewers: { me: { name: "A", views: 2, first: "3", last: "4" } } }, local = { views: 4, days: { a: 3 }, viewers: { me: { name: "B", views: 5, first: "1", last: "2" } } };
  const m = mergeActivity(site, local);
  assert.deepEqual(m, { views: 9, days: { a: 3, b: 5 }, viewers: { me: { name: "A", views: 5, first: "1", last: "4" } } });
  assert.deepEqual(mergeActivity(m, local), m);
});

test("the command: looks unless told to copy, and shows no words unless asked", (t) => {
  const l = laptop(t);
  l.art("d1", "design", { folder: "f1" }, design({ [`project/${SECRET}.png`]: bin(10) })); l.art("game", "code");
  const before = l.shot(), env = { PATH: process.env.PATH, HOME: l.root };
  const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, "site/scripts/import-local.mjs"), "--data", l.data, ...a], { env, encoding: "utf8" });
  const r = run();
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^Only looking: nothing is written/);
  assert.match(r.stdout, /would copy +design +d1, 3 files/); assert.match(r.stdout, /without the folder it is in/); assert.match(r.stdout, /stays behind +code +game: code renders/);
  assert.ok(!r.stdout.includes("recipe"), r.stdout); assert.match(run("--titles").stdout, /recipe/);
  for (const [a, re] of [[["--copy"], /needs SUPABASE_URL/], [["--create-user"], /goes with --copy/], [["--copy", "--dry-run"], /opposite/], [["--over", "nope"], /no render with that id/], [["--what"], /unknown argument/], [["--state", path.join(l.data, "s.json")], /only read/]]) { const x = run(...a); assert.equal(x.status, 1, a.join(" ")); assert.match(x.stderr, re); }
  assert.equal(l.shot(), before);
});

test("the command copies with --copy, notes how it left things beside the data, and answers 1 when something isn't right", (t) => {
  const l = laptop(t), db = path.join(l.root, "db.json");
  for (const id of ["d1", "d2"]) l.art(id, "design", {}, design({ [`project/${SECRET}.png`.replace("'", "")]: bin(10) }));
  // The Supabase client the command loads is the stand-in, kept in a file from one run to the next.
  l.put("client.mjs", `import fs from "node:fs"; import { fakeDb } from ${JSON.stringify(new URL("./fake-supabase.mjs", import.meta.url).href)};
const was = fs.existsSync(${JSON.stringify(db)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(db)})) : { users: [], rows: [], files: [] };
const db = fakeDb(), users = was.users; db.rows.push(...was.rows); for (const [k, v] of was.files) db.files.set(k, Buffer.from(v, "base64"));
process.on("exit", () => fs.writeFileSync(${JSON.stringify(db)}, JSON.stringify({ users, rows: db.rows, files: [...db.files].map(([k, v]) => [k, v.toString("base64")]) })));
export const createClient = () => ({ ...db.client(null), auth: { admin: { listUsers: async () => ({ data: { users }, error: null }), createUser: async ({ email }) => { const user = { id: "u" + users.length, email }; users.push(user); return { data: { user }, error: null }; } } } });`, l.root);
  l.put("hook.mjs", `export const resolve = (name, ctx, next) => name === "@supabase/supabase-js" ? { url: ${JSON.stringify(new URL(`file://${path.join(l.root, "client.mjs")}`).href)}, shortCircuit: true } : next(name, ctx);`, l.root);
  l.put("on.mjs", `import { register } from "node:module"; register(${JSON.stringify(new URL(`file://${path.join(l.root, "hook.mjs")}`).href)});`, l.root);
  const env = { PATH: process.env.PATH, HOME: l.root, SUPABASE_URL: "http://stand-in.invalid", SUPABASE_SERVICE_ROLE_KEY: "made-up" };
  const run = (...a) => spawnSync(process.execPath, ["--import", path.join(l.root, "on.mjs"), path.join(ROOT, "site/scripts/import-local.mjs"), "--data", l.data, "--email", "ann@example.invalid", ...a], { env, encoding: "utf8" });
  const kept = () => JSON.parse(fs.readFileSync(db, "utf8")), notes = path.join(l.root, ".openrender-import");

  const look = run(); assert.equal(look.status, 0, look.stderr); assert.match(look.stdout, /no account with that address yet/); assert.equal(kept().rows.length, 0);
  assert.match(run("--copy").stderr, /pass --create-user/);
  const one = run("--copy", "--create-user"); assert.equal(one.status, 0, one.stderr + one.stdout);
  assert.match(one.stdout, /copied +design +d1/); assert.match(one.stdout, /On the site now: 2 the same as on the laptop\./); assert.ok(!/recipe|ann@/.test(one.stdout + one.stderr));
  assert.equal(kept().rows.length, 2); assert.equal(fs.readdirSync(notes).length, 1);
  const noted = fs.readFileSync(path.join(notes, fs.readdirSync(notes)[0]), "utf8"); assert.ok(!/recipe/.test(noted));

  const d = kept(); d.rows.find((r) => r.id === "d1").rev++; d.rows.find((r) => r.id === "d1").title = "Edited"; d.files.pop(); fs.writeFileSync(db, JSON.stringify(d));
  l.put("artifacts/d1/project/x.md", "x");
  const dry = run(); assert.match(dry.stdout, /Only looking/); assert.match(dry.stdout, /stays behind +design +d1: it was changed on the site since, and on the computer too/); assert.equal(fs.readFileSync(path.join(notes, fs.readdirSync(notes)[0]), "utf8"), noted);
  const two = run("--copy"); assert.equal(two.status, 1); assert.match(two.stdout, /1 NOT right:\n +design +d2: 1 file missing/); assert.match(two.stdout, /--copy --over <id>/);
  const three = run("--copy", "--over", "d1", "--over", "d2"); assert.equal(three.status, 0, three.stdout); assert.match(three.stdout, /updated +2/);
});
