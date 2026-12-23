// Board thumbnails, with a stand-in for Chrome: the browser is not started in a session of its own, stopping it
// leaves none of its processes behind, and a capture that fails is tried again.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { openThumbs, pidsHolding, workersFrom } from "../lib/thumbs.mjs";
import { dashKey } from "../lib/dash-files.mjs";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() - t0 > ms) return v;
    await wait(50);
  }
}
const ps = () => execFileSync("ps", ["-Ao", "pid=,args="], { encoding: "utf8" });
const holding = (mark) => pidsHolding(ps(), [mark]);
const pgid = (pid) => execFileSync("ps", ["-o", "pgid=", "-p", String(pid)], { encoding: "utf8" }).trim();

// A folder with a design of `n` boards on page p1, and a stand-in browser. The stand-in is a shell script that
// counts each start in tries.log at once and then runs a Node script in its place (same process), which logs one
// JSON line per start ({pgid, profile, n}), starts a helper in a session of its own that holds the profile on its
// command line (as Chrome's crash handler does) and then, by `mode`: "ok" writes the picture and says so, "hang"
// does nothing, "fail-once" exits 1 the first time and works after.
//
// Tries are counted by the shell, not by Node: a hung try is stopped after its timeout, and Node takes 50 ms to
// start (several hundred on a busy machine), so a try stopped before Node logged anything went uncounted and "three
// tries" read as two. The shell writes its line within a few milliseconds of the start.
function setup(n, mode) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-thumbs-"));
  const log = path.join(base, "browser.log");
  const triesLog = path.join(base, "tries.log");
  const script = path.join(base, "fake-browser.mjs");
  const fake = path.join(base, "fake-browser");
  fs.writeFileSync(fake, `#!/bin/sh\ncase "$1" in --warm) exit 0;; esac\necho "$$" >> '${triesLog}'\nexec '${process.execPath}' '${script}' "$@"\n`);
  fs.writeFileSync(script, `
import fs from "node:fs";
import { spawn, execFileSync } from "node:child_process";
const arg = (k) => process.argv.find((a) => a.startsWith(k + "=")).slice(k.length + 1);
const profile = arg("--user-data-dir"), shot = arg("--screenshot");
const pgid = execFileSync("ps", ["-o", "pgid=", "-p", String(process.pid)], { encoding: "utf8" }).trim();
let n = 0;
try { n = fs.readFileSync(${JSON.stringify(log)}, "utf8").trim().split("\\n").length; } catch {}
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ pgid, profile, n, pid: process.pid }) + "\\n");
spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", "--", "--user-data-dir=" + profile], { detached: true, stdio: "ignore" }).unref();
const mode = ${JSON.stringify(mode)};
if (mode === "fail-once" && n === 0) process.exit(1);
if (mode === "hang") setInterval(() => {}, 1000);
else {
  fs.writeFileSync(shot, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  process.stderr.write("4 bytes written to file " + shot + "\\n");
  setInterval(() => {}, 1000);   // like Chrome, slow to shut down
}
`);
  fs.chmodSync(fake, 0o755);
  // The first start of an executable just written is slow on macOS (the system checks it: 250 to 450 ms, longer than
  // the hang test's timeout). Started once here, later starts are quick.
  execFileSync(fake, ["--warm"]);
  const boards = {};
  fs.mkdirSync(path.join(base, "project"));
  for (let i = 0; i < n; i++) {
    boards[`b${i}.dc.html`] = { page: "p1", x: i * 400, y: 0, w: 390, h: 844 };
    fs.writeFileSync(path.join(base, "project", `b${i}.dc.html`), `<p>board ${i}</p>`);
  }
  const store = {
    get: () => ({ type: "design", index: "project/index.html" }),
    readCanvas: () => ({ canvas: { pages: [{ id: "p1" }], boards } }),
    boardFile: (id, file) => path.join(base, "project", file),
  };
  const events = [];
  const starts = () => { try { return fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { return []; } };
  const tries = () => { try { return fs.readFileSync(triesLog, "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
  const open = (opts = {}) => openThumbs({
    store, dataDir: path.join(base, "data"), emit: (e) => events.push(e), origin: () => "http://127.0.0.1:1", browser: fake, ...opts,
  });
  return { base, events, starts, tries, open, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

test("thumbnails: a board's picture is of its design system too: a change to the system takes it again", async () => {
  const T = setup(1, "ok");
  let key = "sys:a";
  const th = T.open({ extraKey: () => key });
  try {
    assert.equal(th.forPage("d", "p1").pending, 1);
    await until(() => T.events.length === 1);
    const first = th.forPage("d", "p1");
    assert.equal(first.pending, 0);
    key = "sys:b";
    const changed = th.forPage("d", "p1");
    assert.equal(changed.pending, 1, "a new picture for the new tokens");
    assert.equal(changed.thumbs["b0.dc.html"], undefined);
    await until(() => T.events.length === 2);
    key = "sys:a";
    assert.deepEqual(th.forPage("d", "p1").thumbs, first.thumbs, "the earlier picture again");
  } finally {
    th.close();
    T.cleanup();
  }
});

test("thumbnails: two at once by default, OPENRENDER_THUMB_WORKERS to change it", () => {
  assert.equal(workersFrom({}), 2);
  assert.equal(workersFrom({ OPENRENDER_THUMB_WORKERS: "4" }), 4);
  assert.equal(workersFrom({ OPENRENDER_THUMB_WORKERS: "0" }), 2);
  assert.equal(workersFrom({ OPENRENDER_THUMB_WORKERS: "x" }), 2);
  assert.deepEqual(pidsHolding("  12 /x/Chrome --user-data-dir=/p/w0-a\n  13 /x/Helper --database=/p/w0-a/Crashpad\n  14 /x/other\n", ["/p/w0-a"]), [12, 13]);
});

test("thumbnails: the browser runs in the server's own session, and nothing of it is left once the picture is taken", async () => {
  const T = setup(3, "ok");
  const th = T.open();
  try {
    const first = th.forPage("d", "p1");
    assert.equal(first.pending, 3);
    assert.equal(th.pending, 3);
    await until(() => T.events.length === 3);
    assert.equal(T.events.length, 3);
    const starts = T.starts();
    assert.equal(starts.length, 3);
    for (const s of starts) assert.equal(s.pgid, pgid(process.pid), "not detached: same process group as the server");
    // Profiles in use at once: at most two.
    assert.ok(starts.every((s) => /\/w[01]-[^/]+$/.test(s.profile)), "two workers by default");
    // The browser, its helper (in a session of its own) and its profile folder: all gone.
    for (const s of starts) {
      await until(() => holding(s.profile).length === 0);
      assert.deepEqual(holding(s.profile), [], `processes left for ${s.profile}`);
      assert.ok(await until(() => !fs.existsSync(s.profile), 4000), "profile removed");
    }
    const again = th.forPage("d", "p1");
    assert.equal(again.pending, 0);
    assert.equal(Object.keys(again.thumbs).length, 3);
  } finally {
    th.close();
    T.cleanup();
  }
});

test("thumbnails: a capture that fails or hangs is tried again, three tries in all", async () => {
  const T = setup(1, "fail-once");
  const th = T.open({ retry: [100, 100] });
  try {
    th.forPage("d", "p1");
    await until(() => T.events.length === 1);
    assert.equal(T.events.length, 1, "taken on the second try");
    assert.equal(T.tries(), 2);
    assert.equal(th.forPage("d", "p1").pending, 0);
  } finally {
    th.close();
    T.cleanup();
  }

  const H = setup(1, "hang");
  const hh = H.open({ retry: [100, 100], timeout: 400 });
  try {
    hh.forPage("d", "p1");
    await until(() => H.tries() === 1);
    // Waiting for a retry, the board is still pending and a new look doesn't start it early.
    await until(() => hh.waiting === 1, 3000);
    assert.equal(hh.waiting, 1);
    assert.equal(hh.forPage("d", "p1").pending, 1);
    assert.equal(hh.pending, 0);
    await until(() => H.tries() === 3 && hh.pending === 0 && hh.waiting === 0, 6000);
    assert.equal(H.tries(), 3);
    await wait(300);
    assert.equal(H.tries(), 3, "no fourth try");
    assert.equal(hh.forPage("d", "p1").pending, 0, "given up for this version of the board");
    assert.equal(H.events.length, 0);
    // Not for good: the browser may have been in the middle of an update. With the hour gone it is tried again.
    const real = Date.now;
    Date.now = () => real() + 3600001;
    try { assert.equal(hh.forPage("d", "p1").pending, 1, "tried again an hour later"); } finally { Date.now = real; }
    await until(() => H.tries() === 4, 6000);
    for (const s of H.starts()) {
      await until(() => holding(s.profile).length === 0);
      assert.deepEqual(holding(s.profile), [], "a timed-out browser leaves nothing behind");
    }
  } finally {
    hh.close();
    H.cleanup();
  }
});

test("thumbnails: closing stops every browser still running, helpers included", async () => {
  const T = setup(2, "hang");
  const th = T.open({ timeout: 60000 });
  th.forPage("d", "p1");
  await until(() => T.starts().length === 2 && T.starts().every((s) => holding(s.profile).length >= 2));
  const starts = T.starts();
  assert.equal(starts.length, 2);
  for (const s of starts) assert.ok(holding(s.profile).length >= 2, "browser and helper running");
  th.close();
  await wait(100);
  for (const s of starts) {
    assert.deepEqual(holding(s.profile), [], "nothing left once closed");
    assert.equal(fs.existsSync(s.profile), false);
  }
  T.cleanup();
});

test("a dashboard's picture is named by the design system its look follows too, and by nothing more without one", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-thumbs-"));
  const types = { dash: "data", sys: "design-system" };
  const put = (rel, text) => { const f = path.join(base, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const store = { get: (id) => { if (!types[id]) throw new Error(`no ${id}`); return { id, type: types[id] }; }, rootOf: (id) => path.join(base, id) };
  const th = openThumbs({ store, dataDir: path.join(base, "data"), origin: () => "http://127.0.0.1:9", browser: "/nowhere", workers: 0 });
  // a picture is there once it has been taken under the name the dashboard asks for
  const name = () => { const n = th.pending; assert.equal(th.coverDash("dash"), null); return th.pending > n; };
  try {
    put("dash/project/dash/meta.json", "{}");
    const plain = `${dashKey(path.join(base, "dash"))}-1280x800.jpg`;
    put(`data/cache/thumbs/${plain}`, "x");
    assert.equal(th.coverDash("dash"), `/thumbs/${plain}`);
    put("sys/project/tokens.json", "{}");
    put("dash/project/dash/look.json", JSON.stringify({ system: { name: "S", designSystem: "sys" } }));
    assert.ok(name(), "linked: a picture of its own");
    assert.ok(!name(), "asked for once");
    put("sys/project/tokens.json", '{"color": {}}');
    assert.ok(name(), "the system changed: a new one");
    delete types.sys;
    assert.ok(name(), "the system is gone: a new one");
  } finally { th.close(); fs.rmSync(base, { recursive: true, force: true }); }
});

test("thumbnails: the few more taken while a page is left alone come from the pages next to it, the next one first", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-thumbs-near-"));
  fs.mkdirSync(path.join(base, "project"));
  const boards = {};
  for (const p of [1, 2, 3, 4, 5]) for (const k of [0, 1]) { const f = `p${p}b${k}.dc.html`; boards[f] = { page: `p${p}`, x: k * 400, y: 0, w: 390, h: 844 }; fs.writeFileSync(path.join(base, "project", f), `<p>${f}</p>`); }
  const store = { get: () => ({ type: "design", index: "project/index.html" }), readCanvas: () => ({ canvas: { pages: [1, 2, 3, 4, 5].map((p) => ({ id: `p${p}` })), boards } }), boardFile: (id, file) => path.join(base, "project", file) };
  const th = openThumbs({ store, dataDir: path.join(base, "data"), emit: () => {}, origin: () => "http://127.0.0.1:1", browser: "/no/such/browser" });
  try {
    const { missing } = th.forPage("d", "p3", { queue: false, more: 6 });
    assert.deepEqual(missing, ["p3b0.dc.html", "p3b1.dc.html", "p4b0.dc.html", "p4b1.dc.html", "p2b0.dc.html", "p2b1.dc.html", "p5b0.dc.html", "p5b1.dc.html"]);
  } finally { th.close(); fs.rmSync(base, { recursive: true, force: true }); }
});
