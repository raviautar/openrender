// A disk that fills up in the middle of a write, at every place it can: what is refused isn't in, what was there is still
// there, nothing half is left, and the answer says it in plain words. The disk is made full by hand, inside one data folder.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openThumbs } from "../lib/thumbs.mjs";
import { openStore } from "../lib/store.mjs";
import { asOne, writeAtomic, writeAll, removeFile, whenDone } from "../lib/atomic.mjs";
import { startServer, tempDirs } from "./helpers.mjs";

// From the nth file written under dir on, none has room (big: only one of more bytes than that). Answers how many were
// written before it was over.
const real = { openSync: fs.openSync, writeFileSync: fs.writeFileSync, copyFileSync: fs.copyFileSync, mkdirSync: fs.mkdirSync, mkdtempSync: fs.mkdtempSync, cpSync: fs.cpSync };
// (Node reads cpSync's own functions off fs the first time it runs: now, not while they are ours)
{ const d = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-test-")); fs.cpSync(d, d + "-2", { recursive: true }); fs.rmdirSync(d); fs.rmdirSync(d + "-2"); }
const noRoom = () => Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
async function full(dir, n, fn, { big = null } = {}) {
  let k = 0;
  const mine = (f) => String(f).startsWith(dir), hit = () => { if (big == null && k++ >= n) throw noRoom(); };
  fs.openSync = (f, flags, ...a) => { if (mine(f) && /w|a/.test(String(flags))) hit(); return real.openSync(f, flags, ...a); };
  fs.writeFileSync = (f, data, ...a) => { if (typeof f === "string" && mine(f)) hit(); if (big != null && data.length > big && (typeof f === "number" || mine(f))) { real.writeFileSync(f, Buffer.from(data).subarray(0, big), ...a); throw noRoom(); } return real.writeFileSync(f, data, ...a); };
  fs.copyFileSync = (a, b, ...x) => { if (mine(b)) { hit(); if (big != null && fs.statSync(a).size > big) throw noRoom(); } return real.copyFileSync(a, b, ...x); };
  fs.mkdirSync = (d, ...a) => { if (mine(d) && !fs.existsSync(d)) hit(); return real.mkdirSync(d, ...a); };
  fs.mkdtempSync = (d, ...a) => { if (mine(d)) hit(); return real.mkdtempSync(d, ...a); };
  fs.cpSync = (a, b, ...x) => { if (mine(b)) { real.mkdirSync(b, { recursive: true }); hit(); } return real.cpSync(a, b, ...x); };
  try { return await fn(); } finally { Object.assign(fs, real); }
}
const everyFile = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => [path.relative(dir, path.join(e.parentPath ?? e.path, e.name)), fs.readFileSync(path.join(e.parentPath ?? e.path, e.name), "base64")]));

async function setup(t, opts = {}) {
  const quiet = console.error;
  console.error = () => {};
  let now = Date.now();
  const s = await startServer({ watch: false, browser: null, versionClock: () => now, ...opts });
  t.after(async () => { console.error = quiet; await s.stop(); });
  const api = async (method, u, body) => {
    const raw = Buffer.isBuffer(body), r = await fetch(s.url + u, { method, headers: body && !raw ? { "content-type": "application/json" } : {}, body: raw || body == null ? body : JSON.stringify(body) });
    return { status: r.status, data: await r.json() };
  };
  const ok = async (...a) => { const r = await api(...a); assert.ok(r.status < 300, `${a[0]} ${a[1]}: ${JSON.stringify(r.data)}`); return r.data; };
  const make = async (type, more = {}) => (await ok("POST", "/api/artifacts", { type, title: "T", ...more })).id;
  return { ...s, api, ok, make, later: (ms) => { now += ms; }, root: (id) => path.join(s.dataDir, "artifacts", id) };
}

// The write tried with the disk full from its first file on, its second, ... until it goes through. Its folder holds what
// it held, byte for byte, each time it is refused (its list of batches and its history's times aside).
async function allOrNone(w, id, write, { max = 60 } = {}) {
  let refused = 0;
  for (let n = 0; n < max; n++) {
    const before = everyFile(w.root(id)), r = await full(w.dataDir, n, write);
    if (r.status < 300) return refused;
    refused++;
    assert.deepEqual([r.status, r.data.error.replace("Nothing was written: ", "")], [507, "the disk is full"], `at file ${n}`);
    const after = everyFile(w.root(id));
    for (const f of new Set([...Object.keys(before), ...Object.keys(after)])) if (f !== ".batches.json" && !f.includes("history") && !f.startsWith(".versions")) assert.equal(after[f], before[f], `at file ${n}: ${f}`);
    assert.ok(!Object.keys(after).some((f) => /\.oa-tmp|\.tmp/.test(f)), "nothing half is left");
  }
  assert.fail("it never went through");
}

test("a write the full disk refuses isn't in all the same: a doc's words, a tab, a design system, code, an agent's edit", async (t) => {
  const w = await setup(t);
  const doc = await w.make("doc"), at = `/api/artifacts/${doc}/doc`;
  await w.ok("PUT", `${at}/tabs/t1`, { markdown: "One." });
  await w.ok("POST", `${at}/tabs`, { title: "Two" });
  await w.ok("PUT", `${at}/tabs/t2`, { markdown: "Words of the second." });
  assert.ok(await allOrNone(w, doc, () => w.api("PUT", `${at}/tabs/t1`, { markdown: "One, and more." })) > 1);
  assert.ok(await allOrNone(w, doc, () => w.api("POST", `${at}/tabs/t1/edits`, { as: "agent", name: "Bot", edits: [{ find: "more", replace: "more, by Bot" }] })) > 1);
  assert.ok(await allOrNone(w, doc, () => w.api("DELETE", `${at}/tabs/t2`)) > 1);
  assert.ok(await allOrNone(w, doc, () => w.api("POST", `${at}/tabs`, { title: "Three" })) > 1);
  const page = await w.make("code", { kind: "html" }), kept = `/api/artifacts/${page}/runtime/storage`;      // what a page saves for its reader
  await w.ok("PUT", kept, { key: "a", value: "was" });
  assert.ok(await allOrNone(w, page, () => w.api("PUT", kept, { key: "a", value: "is" })) >= 1);
  const ds = await w.make("design-system");
  await w.ok("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": "Plain." } });
  assert.ok(await allOrNone(w, ds, () => w.api("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": "Plainer.", "tokens.json": "{\"color\": {\"ink\": \"#111\"}}" } })) > 1);
  assert.ok(await allOrNone(w, ds, () => w.api("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": null } })) > 1);
  const code = await w.make("code", { kind: "html" }), hash = (await w.ok("GET", `/api/artifacts/${code}/code`)).hash;
  assert.ok(await allOrNone(w, code, () => w.api("PUT", `/api/artifacts/${code}/code`, { as: "agent", name: "Bot", text: "<p>New</p>", base: hash })) > 1);
  const dash = await w.make("data");
  assert.ok(await allOrNone(w, dash, () => w.api("POST", `/api/artifacts/${dash}/dash/write`, { writes: [{ op: "set", path: "files/app.js", data: { text: "1" } }, { op: "set", path: "dash/meta", data: { title: "Sales" } }] })) > 1);
});

test("a version is put back whole or not at all, in every kind that has them", async (t) => {
  const w = await setup(t), board = (file, html) => ({ op: "board.add", file, entry: { x: 0, y: 0, w: 9, h: 9 }, html });
  const back = async (id) => { const v = await w.ok("GET", `/api/artifacts/${id}/versions`); assert.ok(v.length > 1); return () => w.api("POST", `/api/artifacts/${id}/versions/${v.at(-1).id}/restore`, {}); };
  const design = await w.make("design"), ops = (...o) => w.ok("POST", `/api/artifacts/${design}/canvas/ops`, { ops: o });
  await ops(board("a.dc.html", "A one"), board("b.dc.html", "B one"));
  w.later(61000);
  await ops({ op: "board.html", file: "a.dc.html", html: "A two" }, { op: "board.html", file: "b.dc.html", html: "B two" }, board("c.dc.html", "C"));
  assert.ok(await allOrNone(w, design, await back(design)) > 1);
  assert.deepEqual(fs.readdirSync(path.join(w.root(design), "project")).sort(), ["a.dc.html", "b.dc.html", "canvas.json"]);
  const deck = await w.make("slides"), slide = (html) => w.ok("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.add", html }] });
  await slide("<h1>One</h1>");
  w.later(61000);
  await slide("<h1>Two</h1>");
  assert.ok(await allOrNone(w, deck, await back(deck)) > 1);
});

test("a version that couldn't keep one of its boards isn't made, and an old one that lacks one never takes the board away", async (t) => {
  const w = await setup(t), id = await w.make("design"), at = `/api/artifacts/${id}`;
  const ops = (...o) => w.api("POST", `${at}/canvas/ops`, { ops: o });
  await ops({ op: "note.add", id: "n1", note: { x: 0, y: 0, text: "first" } });
  w.later(61000);
  // the board fits, the copy of it for the version doesn't; the version's own small files would
  const copies = fs.copyFileSync;
  const html = "<p>" + "words ".repeat(5000) + "</p>";
  fs.copyFileSync = (a, b, ...x) => { if (String(b).includes(".versions")) throw noRoom(); return copies(a, b, ...x); };
  const r = await ops({ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 }, html });
  fs.copyFileSync = copies;
  assert.equal(r.status, 200, "the edit itself is in");
  const holds = async () => { for (const v of await w.ok("GET", `${at}/versions`)) { const one = await w.ok("GET", `${at}/versions/${v.id}`); for (const f of Object.keys(one.canvas.canvas.boards)) assert.ok(one.files.includes(`project/${f}`), `version ${v.id} lists ${f} and doesn't hold it`); } };
  await holds();
  await ops({ op: "note.update", id: "n1", set: { text: "second" } });
  await holds();
  // one an older server made: its manifest lacks the board
  const vdir = path.join(w.root(id), ".versions", "v"), [last] = await w.ok("GET", `${at}/versions`), file = path.join(vdir, `${last.id}.json`), m = JSON.parse(fs.readFileSync(file));
  delete m.files["project/a.dc.html"];
  fs.writeFileSync(file, JSON.stringify(m));
  w.later(61000);
  await ops({ op: "note.update", id: "n1", set: { text: "third" } });
  await w.ok("POST", `${at}/versions/${last.id}/restore`, {});
  assert.equal(fs.readFileSync(path.join(w.root(id), "project", "a.dc.html"), "utf8"), html);
});

test("a version's copy a power cut left empty is never put back, and is made again by the next version that holds the same text", async (t) => {
  const w = await setup(t), id = await w.make("design"), at = `/api/artifacts/${id}`, ops = (...o) => w.ok("POST", `${at}/canvas/ops`, { ops: o });
  await ops({ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 }, html: "A one" });
  const [first] = await w.ok("GET", `${at}/versions`), dir = path.join(w.root(id), ".versions"), hash = JSON.parse(fs.readFileSync(path.join(dir, "v", `${first.id}.json`))).files["project/a.dc.html"];
  w.later(61000);
  await ops({ op: "board.html", file: "a.dc.html", html: "A two" });
  fs.writeFileSync(path.join(dir, "blobs", hash), "");
  const r = await w.api("POST", `${at}/versions/${first.id}/restore`, {});
  assert.equal(r.status, 503);
  assert.match(r.data.error, /Nothing was restored/);
  assert.equal(fs.readFileSync(path.join(w.root(id), "project", "a.dc.html"), "utf8"), "A two");
  w.later(61000);
  await ops({ op: "board.html", file: "a.dc.html", html: "A one" });
  assert.equal(fs.readFileSync(path.join(dir, "blobs", hash), "utf8"), "A one");
  await w.ok("POST", `${at}/versions/${first.id}/restore`, {});
});

test("what can't be made whole isn't there: a new render, a copy, an import, one turned into another", async (t) => {
  const w = await setup(t), doc = await w.make("doc"), art = path.join(w.dataDir, "artifacts");
  await w.ok("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "# One\n\nWords.\n\n# Two\n\nMore." });
  const design = await w.make("design");
  await w.ok("POST", `/api/artifacts/${design}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 9, h: 9 }, html: "A" }] });
  const zip = Buffer.from(await (await fetch(`${w.url}/api/artifacts/${design}/export?format=source`)).arrayBuffer());
  const mid = "once-and-again";
  for (const [what, ask] of Object.entries({
    "a new one": () => w.api("POST", "/api/artifacts", { type: "slides", title: "N", mid }),
    "a copy": () => w.api("POST", `/api/artifacts/${design}/duplicate`, { mid: mid + 2 }),
    "a Markdown file": () => w.api("POST", `/api/artifacts/import?file=x.md&mid=${mid}3`, Buffer.from("# Hi\n\nWords.")),
    "a .zip": () => w.api("POST", `/api/artifacts/import?file=x.zip&mid=${mid}4`, zip),
    "a doc as slides": () => w.api("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides", mid: mid + 5 }),
  })) {
    const was = fs.readdirSync(art).sort();
    let n = 0, r;
    for (; n < 80; n++) {
      r = await full(w.dataDir, n, ask);
      if (r.status < 300) break;
      assert.deepEqual([r.status, r.data.error], [507, "the disk is full"], `${what}, at file ${n}`);
      assert.deepEqual(fs.readdirSync(art).sort(), was, `${what}, at file ${n}: no folder of it stays`);
      assert.equal((await w.ok("GET", "/api/trash")).length, 0, "nor in the trash");
    }
    assert.ok(n > 1 && r.status < 300, what);
    assert.equal(fs.readdirSync(art).length, was.length + 1, what);
  }
});

test("a board picture on a full disk: the server goes on, half a picture is never kept, and it is taken once there is room", async (t) => {
  const dirs = tempDirs(), quiet = console.error, lost = [];
  console.error = () => {};
  const onLost = (e) => lost.push(e);
  process.on("unhandledRejection", onLost);
  const store = openStore({ dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir }), a = store.create({ type: "design" });
  store.canvasOps(a.id, [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 100, h: 100 }, html: "A" }]);
  // a browser whose disk is full the first time: it says 900 bytes and 3 are there
  const bin = path.join(dirs.base, "browser.sh"), seen = path.join(dirs.base, "seen");
  fs.writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do case "$a" in --screenshot=*) f="\${a#--screenshot=}";; esac; done\nprintf abc > "$f"\nif [ -e "${seen}" ]; then echo "3 bytes written to file $f" >&2; else touch "${seen}"; echo "900 bytes written to file $f" >&2; fi\n`, { mode: 0o755 });
  const thumbs = openThumbs({ store, dataDir: dirs.dataDir, origin: () => "http://127.0.0.1:1", browser: bin, workers: 1, retry: [20, 40] });
  t.after(() => { console.error = quiet; process.off("unhandledRejection", onLost); thumbs.close(); dirs.cleanup(); });
  const until = async (fn) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } assert.fail("it took too long"); };
  await full(dirs.dataDir, 0, async () => { thumbs.forPage(a.id); await new Promise((r) => setTimeout(r, 400)); });
  assert.deepEqual(lost, [], "nothing that would end the server");
  await until(() => Object.keys(thumbs.forPage(a.id).thumbs).length);
  const [name] = fs.readdirSync(path.join(dirs.dataDir, "cache", "thumbs")).filter((f) => f.endsWith(".jpg") && !f.startsWith("."));
  assert.ok(fs.existsSync(seen) && thumbs.file(name));
});

test("several writes as one: put back in order, one inside another, and what comes after only when it went through", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const f = (n) => path.join(dir, n), read = () => Object.fromEntries(fs.readdirSync(dir).sort().map((n) => [n, fs.readFileSync(f(n), "utf8")]));
  fs.writeFileSync(f("a"), "a"); fs.writeFileSync(f("b"), "b");
  const was = read(), after = [];
  assert.throws(() => asOne(() => {
    writeAtomic(f("a"), "a2"); writeAtomic(f("a"), "a3"); removeFile(f("b")); removeFile(f("none"));
    writeAll([{ file: f("c"), data: "c" }, { file: f("a"), data: null }]);
    asOne(() => writeAtomic(f("b"), "b2"));
    whenDone(() => after.push("no"));
    throw new Error("stop");
  }), /stop/);
  assert.deepEqual([read(), after], [was, []]);
  asOne(() => {
    writeAtomic(f("a"), "a2");
    // one inside that fails and is got over takes only its own back
    try { asOne(() => { writeAtomic(f("a"), "a3"); removeFile(f("b")); throw new Error("x"); }); } catch {}
    whenDone(() => after.push("yes"));
  });
  assert.deepEqual([read(), after], [{ a: "a2", b: "b" }, ["yes"]]);
});
