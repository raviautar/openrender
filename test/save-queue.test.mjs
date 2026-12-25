// Edits on their way to the server: kept and sent again when it refuses the connection, hangs or breaks, applied
// once, and not lost with the page. Against a real server that is stopped, hung and started again.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createApp } from "../lib/http.mjs";
import { openBatches } from "../lib/batches.mjs";
import { createSaveQueue, bindSaveQueue, saveNotice } from "../viewer/save-queue.js";
import { ROOT, tempDirs, startServer, collectEvents } from "./helpers.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const t = Date.now(); while (!(await fn())) { if (Date.now() - t > ms) throw new Error("waited too long"); await sleep(10); } }
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
const get = (url) => fetch(url, { headers: { connection: "close" } }).then((r) => r.json());
const filled = async (at) => Object.keys((await get(at)).sheets.s1.cells).sort();
function memoryStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
const FAST = { wait: () => 20, timeout: () => 400 };

// A server on a fixed port that can go away and come back with the same files.
async function flakyServer() {
  const dirs = tempDirs();
  let app = null, port = 0;
  const up = async () => {
    app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false });
    await new Promise((r, no) => { app.server.once("error", no); app.server.listen(port, "127.0.0.1", r); });
    port = app.server.address().port;
  };
  const down = async () => { const a = app; app = null; if (a) { a.server.closeAllConnections?.(); await a.close(); } };
  await up();
  return { up, down, url: `http://127.0.0.1:${port}`, async stop() { await down(); dirs.cleanup(); } };
}
// A proxy in front of it: hangs, breaks, or loses the answer after the server did the work.
async function proxyTo(target) {
  const p = { mode: "pass", seen: 0 };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    p.seen++;
    if (p.mode === "hang") return;
    if (p.mode === "broken") { res.writeHead(503); res.end("bad gateway"); return; }
    const r = await fetch(target + req.url, { method: req.method, headers: { "content-type": "application/json" }, body: chunks.length ? Buffer.concat(chunks) : undefined });
    const text = await r.text();
    if (p.mode === "lose the answer") return;
    res.writeHead(r.status, { "content-type": "application/json" });
    res.end(text);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  p.url = `http://127.0.0.1:${server.address().port}`;
  p.stop = () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); };
  return p;
}

test("a sheet's edits made while the server is down are kept, and saved in order when it is back", async () => {
  const s = await flakyServer();
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const states = [];
    const q = createSaveQueue({ url: `${s.url}/api/artifacts/${a.id}/sheet/ops`, client: "me", together: true, onState: (x) => states.push(x.state), ...FAST, timeout: () => 20000 });
    q.add([{ op: "cells.set", at: "A1", values: [["first"]] }]);
    await until(() => !q.size);
    await s.down();
    q.add([{ op: "cells.set", at: "A2", values: [["offline"]] }]);
    q.add([{ op: "rows.insert", at: 1 }]);
    await until(() => q.state.state === "waiting");
    q.add([{ op: "cells.set", at: "A1", values: [["top"]] }]);
    await sleep(100);
    assert.equal(q.size, 3);
    await s.up();
    await until(() => !q.size);
    const { sheets } = await get(`${s.url}/api/artifacts/${a.id}/sheet`);
    assert.deepEqual(Object.fromEntries(Object.entries(sheets.s1.cells).map(([k, c]) => [k, c.v])), { A1: "top", A2: "first", A3: "offline" });
    await until(() => q.state.state === "idle");
    assert.deepEqual(states, ["saving", "idle", "saving", "waiting", "saving", "idle"].filter((x, i, l) => x !== l[i - 1]));
  } finally { await s.stop(); }
});

for (const mode of ["hang", "broken", "lose the answer"]) test(`an edit is applied once when the server seems to ${mode}`, async () => {
  const s = await startServer({ watch: false });
  const p = await proxyTo(s.url);
  try {
    for (const [type, part, op, count] of [
      ["sheet", "sheet", { op: "rows.insert", at: 1 }, (j) => Number(/\d+/.exec(Object.keys(j.sheets.s1.cells)[0])[0]) - 1],
      ["whiteboard", "board", { op: "item.add", id: "x1", item: { kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "hi" } }, (j) => Object.keys(j.board.items).length],
      ["slides", "deck", { op: "slide.add", layout: "blank" }, (j) => j.deck.slides.length],
    ]) {
      const { body: a } = await post(`${s.url}/api/artifacts`, { type, title: "T" });
      const at = `${s.url}/api/artifacts/${a.id}/${part}`;
      if (type === "sheet") await post(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["x"]] }] });
      const before = count(await get(at));
      let refused = 0, saved = null;
      const q = createSaveQueue({ url: `${p.url}/api/artifacts/${a.id}/${part}/ops`, client: "me", onRefused: () => refused++, onSaved: (r) => { saved = r; }, ...FAST });
      p.mode = mode; p.seen = 0;
      q.add([op]);
      await until(() => p.seen >= 2);
      assert.equal(q.size, 1);
      p.mode = "pass";
      await until(() => !q.size);
      assert.equal(refused, 0);
      assert.equal(count(await get(at)), before + 1, type);
      if (mode === "lose the answer") assert.equal(saved.repeated, true);   // a slow machine may repeat the others too
      if (type === "slides") assert.equal(saved.deck.slides.length, before + 1);
    }
  } finally { await p.stop(); await s.stop(); }
});

test("a try that went out on a dead line doesn't hold the edit once the server answers again", async () => {
  const s = await flakyServer(), p = await proxyTo(s.url);
  let q = null;
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    q = createSaveQueue({ url: `${p.url}/api/artifacts/${a.id}/sheet/ops`, client: "me", wait: () => 20, timeout: (bytes, tries) => (tries ? 9000 : 100), aside: 60 });
    p.mode = "hang";
    q.add([{ op: "cells.set", at: "A1", values: [["typed"]] }]);
    await until(() => q.state.state === "waiting" && p.seen > 1);      // the second try is out, and has a minute
    p.mode = "pass";
    await until(() => !q.size, 3000);
    assert.deepEqual(await filled(`${s.url}/api/artifacts/${a.id}/sheet`), ["A1"]);
  } finally { q?.stop(); await p.stop(); await s.stop(); }
});

test("a server that is only slow with an edit isn't asked again and again for it", async () => {
  let edits = 0;
  const q = createSaveQueue({ url: "/x", client: "me", wait: () => 5, timeout: () => 1000, aside: 30, fetch: async (_, o) => {
    if (JSON.parse(o.body).batches) return new Response("{}");
    if (++edits === 1) throw new Error("no connection");
    await new Promise((r, no) => { const t = setTimeout(r, 200); o.signal.addEventListener("abort", () => { clearTimeout(t); no(Object.assign(new Error("x"), { name: "AbortError" })); }); });
    return new Response('{"ok":true}');
  } });
  const b = q.add([{ op: "x" }]);
  assert.deepEqual(await b.done, { ok: true });
  assert.equal(edits, 3);          // no connection; given up once; then it has its time
});

test("a batch applied before the server stopped is known after it starts again", async () => {
  const s = await flakyServer();
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    await post(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["x"]] }] });
    const first = await post(`${at}/ops`, { ops: [{ op: "rows.insert", at: 1 }], batch: "batch-0001" });
    assert.equal(first.body.repeated, undefined);
    await s.down(); await s.up();
    const again = await post(`${at}/ops`, { ops: [{ op: "rows.insert", at: 1 }], batch: "batch-0001" });
    assert.equal(again.body.repeated, true);
    assert.deepEqual([again.body.run, again.body.seq], [first.body.run, first.body.seq]);      // it counts on where it was
    assert.deepEqual(await filled(at), ["A2"]);
  } finally { await s.stop(); }
});

test("an edit the server says no to goes; the ones sent with it are saved", async () => {
  const s = await startServer({ watch: false });
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    const refused = [];
    const q = createSaveQueue({ url: `${at}/ops`, client: "me", together: true, onRefused: (m, b) => refused.push([m, b[0].ops[0].op]), ...FAST });
    q.add([{ op: "cells.set", at: "A1", values: [[1]] }]);
    const bad = q.add([{ op: "chart.remove", chart: "gone" }]);
    q.add([{ op: "cells.set", at: "A2", values: [[2]] }]);
    await until(() => !q.size);
    assert.deepEqual(refused, [["no chart \"gone\" on “Sheet1”; there is none", "chart.remove"]]);
    assert.equal(await bad.done, null);
    assert.deepEqual(await filled(at), ["A1", "A2"]);
  } finally { await s.stop(); }
});

test("an edit made while a refused one is put right does not send the refused one again as it was", async () => {
  const sent = [], lost = [];
  let go;
  const q = createSaveQueue({
    url: "/ops", client: "me", together: true, storage: null, ...FAST, onRefused: (m, b) => lost.push(b[0].ops),
    amend: async (m, b) => { await new Promise((r) => { go = r; }); return b.ops.filter((o) => o !== "gone"); },
    fetch: async (u, o) => { const b = JSON.parse(o.body), ops = b.batches ? b.batches.flatMap((x) => x.ops) : b.ops; sent.push(ops); return new Response(JSON.stringify(ops.includes("gone") ? { error: "no such note" } : {}), { status: ops.includes("gone") ? 400 : 200 }); },
  });
  q.add(["a", "gone", "b"]);
  await until(() => go);
  q.add(["c"]);
  await sleep(50);
  assert.equal(sent.length, 1);
  go();
  await until(() => !q.size);
  assert.deepEqual([sent.slice(1).flat(), lost], [["a", "b", "c"], []]);
});

test("waiting until all is saved says whether it is", async () => {
  let up = false;
  const q = createSaveQueue({ url: "/ops", client: "me", storage: null, ...FAST, fetch: async () => { if (!up) throw new TypeError("fetch failed"); return new Response("{}"); } });
  assert.equal(await q.settled(), true);
  q.add(["a"]);
  assert.equal(await q.settled(60), false);
  up = true;
  assert.equal(await q.settled(), true);
  assert.equal(q.size, 0);
});

test("a page that closes sends what it has left and keeps a copy; the next visit sends what never arrived, once", async () => {
  const s = await startServer({ watch: false });
  const p = await proxyTo(s.url);
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    await post(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["x"]] }] });
    const storage = memoryStorage();
    const make = (client) => createSaveQueue({ url: `${p.url}/api/artifacts/${a.id}/sheet/ops`, client, storeKey: "unsaved:T", storage, ...FAST });
    // Closed while the first is under way: both go out together, in order.
    p.mode = "lose the answer";
    const q = make("one");
    q.add([{ op: "rows.insert", at: 1 }]);
    q.add([{ op: "cells.set", at: "A1", values: [["typed last"]] }]);
    await until(() => p.seen >= 1);
    q.leave(); q.stop();
    await until(async () => (await get(at)).sheets.s1.cells.A1?.v === "typed last");
    assert.equal(storage.length, 1);
    p.mode = "pass";
    const back = await make("two").recover();
    assert.deepEqual([back.saved, back.refused, back.waiting], [0, [], []]);
    assert.equal(storage.length, 0);
    assert.deepEqual(await filled(at), ["A1", "A2"]);
    // Closed offline: the next visit has them, and still keeps them while the server can't be reached.
    p.mode = "broken";
    const q3 = make("three");
    q3.add([{ op: "rows.insert", at: 1 }]);
    await until(() => q3.state.state === "waiting");
    assert.equal(q3.atRisk(), true);
    q3.leave(); q3.stop();
    const q4 = make("four");
    const still = await q4.recover();
    assert.equal(still.waiting.length, 1);
    assert.equal(storage.length, 1);
    p.mode = "pass";
    await until(() => !q4.size);
    assert.equal(storage.length, 0);
    assert.deepEqual(await filled(at), ["A2", "A3"]);
  } finally { await p.stop(); await s.stop(); }
});

test("words still being typed are kept when the page is put away, and dropped once it is back", () => {
  const storage = memoryStorage();
  const q = createSaveQueue({ url: "http://127.0.0.1:1/", client: "me", storeKey: "k", storage, ...FAST });
  q.keep([{ op: "cells.set", at: "A1", values: [["half"]] }]);
  assert.match(storage.getItem("k:me"), /half/);
  q.keep();
  assert.equal(storage.length, 0);
});

test("a write that fails on disk is not left in the server's memory", async () => {
  const s = await startServer({ watch: false });
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    await post(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["x"]] }] });
    const dir = path.join(s.dataDir, "artifacts", a.id, "project", "sheets");
    fs.chmodSync(dir, 0o500);
    const r = await post(`${at}/ops`, { ops: [{ op: "rows.insert", at: 1 }], batch: "batch-0002" });
    fs.chmodSync(dir, 0o700);
    assert.ok(r.status >= 500);
    const ok = await post(`${at}/ops`, { ops: [{ op: "rows.insert", at: 1 }], batch: "batch-0002" });
    assert.equal(ok.status, 200);
    assert.deepEqual(await filled(at), ["A2"]);
  } finally { await s.stop(); }
});

test("others hear of a write once, with the server's run, and read which rows moved and who moved them", async () => {
  const s = await startServer({ watch: false });
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    const { events: heard } = await collectEvents(s.url, (l) => l.filter((e) => e.type === "changed").length >= 2);
    for (let i = 0; i < 2; i++) await post(`${at}/ops`, { ops: [{ op: "rows.insert", at: 2 }], batch: "batch-0003", client: "x" });
    await post(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[1]] }], client: "x" });
    const mine = (await heard).filter((e) => e.type === "changed");
    assert.equal(mine.length, 2);
    const now = await get(at);
    assert.deepEqual(now.moves, [{ seq: 1, client: "x", batch: "batch-0003", sheet: "s1", axis: "rows", at: 1, count: 1 }]);
    assert.equal(mine[0].run, now.run);
  } finally { await s.stop(); }
});

test("the notice says plainly that edits wait, and that they are in", () => {
  const said = [];
  const toast = (text) => { const t = { text, remove() { t.gone = true; } }; said.push(t); return t; };
  const on = saveNotice(toast, () => ({ kick() {} }));
  on({ state: "waiting", offline: true }, { state: "saving" });
  on({ state: "saving" }, { state: "waiting" });
  on({ state: "idle" }, { state: "saving" });
  assert.match(said[0].text, /offline.*kept here/);
  assert.equal(said[0].gone, true);
  assert.match(said[1].text, /^Saved/);
  on({ state: "saving" }, { state: "idle" });
  on({ state: "idle" }, { state: "saving" });
  assert.equal(said.length, 2);
  on({ state: "waiting", message: "You're signed out. Sign in again to save your changes." }, { state: "saving" });
  assert.match(said[2].text, /save your changes\. Your changes are kept here/, "one full stop");
});

// A queue whose requests a test answers: refuse(ops) says no, lose() drops the answer after the work is done.
function queueOn(storage, x = {}) {
  const asked = [], state = { refuse: () => false, lose: false, down: false, ...x };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-queue-")), batches = openBatches({ rootOf: () => dir });
  state.done = [];
  const fetch = async (url, o) => {
    const body = JSON.parse(o.body);
    asked.push(body);
    if (state.down) throw new TypeError("no connection");
    const list = batches.listOf(body);
    let r = null, no = false;
    while (list.length) {
      const b = list.shift();
      try { r = batches.once("a", b.batch, () => { if (b.ops.some(state.refuse)) throw new Error("no"); state.done.push(...b.ops); return { ok: true }; }, () => ({ ok: true }), b.left); }
      catch { no = true; if (b.else) { batches.split("a", b.batch); list.unshift(...b.else); } }
    }
    if (state.lose) throw new TypeError("no connection");
    return new Response(JSON.stringify(r || { error: "no" }), { status: r || !no ? 200 : 400 });
  };
  const open = (client, opts = {}) => createSaveQueue({ url: "/x", client, storeKey: "k", storage, together: true, fetch, ...FAST, ...opts });
  return { state, asked, open, stop: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("edits a visit left, whose answers were lost, are not joined under a new id and applied again", async () => {
  const storage = memoryStorage(), s = queueOn(storage);
  try {
    const a = s.open("one");
    s.state.lose = true;
    a.add([1]); await sleep(5); a.add([2]); a.add([3]);
    a.leave();                                  // they get there, and the page never hears
    a.stop();
    const b = s.open("two");
    assert.equal((await b.recover()).waiting.length, 2);      // the two that went together come together
    b.add([4]);
    s.state.lose = false;
    b.kick();
    await until(() => !b.size);
    assert.deepEqual(s.state.done, [1, 2, 3, 4]);
    b.stop();
    // the same for a page that was put away, and comes back
    const c = s.open("three");
    s.state.down = true;
    c.add([5]); await sleep(5); c.add([6]); c.add([7]);
    s.state.down = false;
    c.leave();
    c.kick();
    await until(() => !c.size);
    assert.deepEqual(s.state.done, [1, 2, 3, 4, 5, 6, 7]);
    c.stop();
  } finally { s.stop(); }
});

test("of edits sent together and left by a closed page, one the server says no to leaves the others to be saved", async () => {
  for (const late of [false, true]) {           // the server says no at once, or only once it can be reached again
    const storage = memoryStorage(), s = queueOn(storage, { down: true, refuse: (op) => op === "bad" });
    try {
      const a = s.open("one");
      a.add([1]); a.add(["bad"]); a.add([2]);
      await sleep(5);
      a.leave();
      a.stop();
      s.state.down = late;
      const b = s.open("two"), back = await b.recover();
      if (late) { assert.equal(back.waiting.length, 1); s.state.down = false; b.kick(); await until(() => !b.size); await back.waiting[0].done; }
      assert.deepEqual(s.state.done, [1, 2]);
      b.stop();
    } finally { s.stop(); }
  }
});

test("a closing page's edits that the server had to take apart go in their order, and once", async () => {
  const s = await startServer({ watch: false });
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: "sheet", title: "T" });
    const at = `${s.url}/api/artifacts/${a.id}/sheet`;
    const put = (v) => ({ op: "cells.set", at: "A1", values: [[v]] }), bad = { op: "chart.remove", chart: "none" }, row = { op: "rows.insert", at: 1 };
    const joined = { id: "joined-01", ops: [row, put("first"), bad], parts: [{ id: "part-0001", n: 2 }, { id: "part-0002", n: 1 }] };
    const r = await post(`${at}/ops`, { batches: [joined, { id: "after-001", ops: [put("second")] }] });
    assert.equal(r.status, 200);
    assert.equal((await get(at)).sheets.s1.cells.A1.v, "second");
    // the same again from the copy the page kept, when the refused op would do by now
    await post(`${at}/ops`, { ops: [{ op: "chart.add", id: "none", range: "A1:B2" }] });
    assert.equal((await post(`${at}/ops`, { ops: joined.ops, batch: "joined-01" })).status, 400);
    for (const id of ["part-0001", "after-001"]) assert.equal((await post(`${at}/ops`, { ops: [row], batch: id })).body.repeated, true);
    assert.equal((await get(at)).sheets.s1.cells.A1.v, "second");
  } finally { await s.stop(); }
});

test("what a closing page sent is known as applied after hundreds of other edits", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-batches-"));
  try {
    let n = 0;
    const once = (b, id, left) => b.once("a", id, () => { n++; return {}; }, () => ({}), { left });
    const b = openBatches({ rootOf: () => dir });
    once(b, "batch-left", true);
    once(b, "batch-sent", false); once(b, "batch-sent", true);      // its answer was lost: the closing page sent it again
    for (let i = 0; i < 500; i++) once(b, `batch-${i}-x`, false);
    const later = openBatches({ rootOf: () => dir });
    assert.equal(once(later, "batch-left", false).repeated, true);
    assert.equal(once(later, "batch-sent", false).repeated, true);
    assert.equal(n, 502);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("words still being typed on a page that was put away stay kept when the edits before them are saved", async () => {
  const storage = memoryStorage(), s = queueOn(storage, { down: true });
  try {
    const a = s.open("one");
    a.add([1]);
    await sleep(5);
    a.keep(["typing"]);
    s.state.down = false;
    a.kick();
    await until(() => !a.size);
    a.stop();                                   // the phone closes the page without a word
    await s.open("two").recover();
    assert.deepEqual(s.state.done, [1, "typing"]);
  } finally { s.stop(); }
});

// ---------- what counts as applied

const SORTS = [
  { type: "design", at: "canvas", versions: "versions", dir: "project", edit: (t, n) => ({ op: "note.add", note: { id: `n${n}`, page: "p1", x: 0, y: 0, w: 99, h: 99, text: t } }), has: (d) => Object.values(d.canvas.notes || {}).map((x) => x.text) },
  { type: "sheet", at: "sheet", versions: "sheet/versions", dir: "project/sheets", edit: (t, n) => ({ op: "cells.set", at: `A${n}`, values: [[t]] }), has: (d) => Object.values(d.sheets.s1.cells).map((c) => c.v) },
  { type: "whiteboard", at: "board", versions: "versions", dir: ".", edit: (t, n) => ({ op: "item.add", item: { id: `i${n}`, kind: "sticky", x: 0, y: 0, w: 99, h: 99, text: t } }), has: (d) => Object.values(d.board.items).map((x) => x.text) },
  { type: "slides", at: "deck", versions: "versions", dir: "project", edit: (t) => ({ op: "slide.add", notes: t }), has: (d) => d.deck.slides.map((x) => x.notes).filter(Boolean) },
];

for (const K of SORTS) test(`${K.type}: a batch is not applied over a version put back after it, and one whose files can't be written is not known, so it comes again`, async (t) => {
  let later = 0;
  const s = await startServer({ watch: false, versionClock: () => Date.now() + later });
  try {
    const { body: a } = await post(`${s.url}/api/artifacts`, { type: K.type, title: "T" });
    const base = `${s.url}/api/artifacts/${a.id}`, root = path.join(s.dataDir, "artifacts", a.id);
    const ops = (text, n, batch) => post(`${base}/${K.at}/ops`, { ops: [K.edit(text, n)], batch });
    const has = async () => K.has(await get(`${base}/${K.at}`));
    const list = async () => { const v = await get(`${base}/${K.versions}`); return Array.isArray(v) ? v : v.versions; };
    const restore = async (v) => { const r = await post(`${base}/${K.versions}/${v}/restore`, {}); assert.equal(r.status, 200, JSON.stringify(r.body)); };
    await ops("one", 1, "batch-one");
    const [first] = await list();
    if (K.type === "sheet") await restore(first.id); else later += 5 * 60000;   // what follows is a version of its own
    await ops("two", 2, "batch-two");
    assert.deepEqual(await has(), ["one", "two"]);
    await restore(first.id);
    assert.deepEqual(await has(), ["one"]);
    // It was saved, then put back by someone: its version has it, the render stays as they left it.
    assert.equal((await ops("two", 2, "batch-two")).body.repeated, true);
    assert.deepEqual(await has(), ["one"]);
    if (process.getuid?.() !== 0) {
      for (const dir of new Set([K.dir, "."])) {
        fs.chmodSync(path.join(root, dir), 0o555);
        try { assert.equal((await ops("three", 3, "batch-three")).status, 500); } finally { fs.chmodSync(path.join(root, dir), 0o755); }
        assert.deepEqual(await has(), ["one"], `a write refused in ${dir} leaves nothing`);
      }
    }
    assert.ok(!(await ops("three", 3, "batch-three")).body.repeated);
    assert.equal((await ops("three", 3, "batch-three")).body.repeated, true);
    assert.deepEqual(await has(), ["one", "three"]);
    assert.deepEqual(fs.readdirSync(root).filter((f) => f.startsWith(".oa-tmp")), []);
  } finally { await s.stop(); }
});

test("an answer that says the edit can come again later keeps it", async () => {
  const tries = [], done = [];
  const q = createSaveQueue({ url: "/x", client: "me", onSaved: () => done.push("saved"), onRefused: () => done.push("refused"), ...FAST,
    fetch: async (u, o) => { tries.push(JSON.parse(o.body).batch); return tries.length < 3 ? new Response(JSON.stringify({ error: "changed somewhere else", again: true }), { status: 409 }) : new Response("{}", { status: 200 }); } });
  q.add([{ op: "a" }]);
  await until(() => !q.size);
  assert.deepEqual(done, ["saved"]);
  assert.equal(new Set(tries).size, 1);
  assert.equal(tries.length, 3);
});

test("an edit of a render the account signed in now can't see waits for the other account", async () => {
  let tries = 0;
  const done = [], states = [];
  const q = createSaveQueue({ url: "/x", client: "me", onSaved: () => done.push("saved"), onRefused: () => done.push("refused"), onState: (s) => states.push(s), ...FAST,
    fetch: async () => (++tries < 3 ? new Response(JSON.stringify({ error: "no artifact abc" }), { status: 404 }) : new Response("{}", { status: 200 })) });
  q.add([{ op: "a" }]);
  await until(() => !q.size);
  assert.deepEqual(done, ["saved"]);
  assert.match(states.find((s) => s.state === "waiting").message, /can't be opened right now/);
});

test("a render in the trash keeps its edits waiting; deleted for good, they are said to be lost and nothing waits", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const id = (await post(`${s.url}/api/artifacts`, { type: "sheet" })).body.id, storage = memoryStorage(), said = [];
    const q = createSaveQueue({ url: `${s.url}/api/artifacts/${id}/sheet/ops`, client: "me", storeKey: "k", storage, onRefused: (m) => said.push(m), ...FAST });
    const gone = (u, method) => fetch(s.url + u, { method, headers: { connection: "close" } }).then((r) => r.json());
    const { trashId } = await gone(`/api/artifacts/${id}`, "DELETE");
    q.add([{ op: "cells.set", at: "A1", values: [["one"]] }]);
    await until(() => q.state.state === "waiting");
    assert.match(q.state.message, /in the Trash/);
    assert.ok(storage.getItem(q.slot));
    await gone(`/api/trash/${trashId}`, "DELETE");
    await until(() => !q.size);
    assert.deepEqual(said, ["this render was deleted for good"]);
    assert.ok(!/one/.test(storage.getItem(q.slot) || ""));
  } finally { await s.stop(); }
});

test("edits that wait go at once when the person comes back to the tab, and are kept when they leave it", async () => {
  const heard = {}, was = { add: globalThis.addEventListener, doc: globalThis.document };
  globalThis.addEventListener = (t, fn) => { heard[t] = fn; };
  globalThis.document = { visibilityState: "visible", addEventListener: globalThis.addEventListener };
  const storage = memoryStorage(), sent = [];
  let signedIn = false;
  const q = createSaveQueue({ url: "/x", client: "c", storeKey: "k", storage, wait: () => 1e6, fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return new Response(JSON.stringify(signedIn ? {} : { error: "You're signed out" }), { status: signedIn ? 200 : 401 }); } });
  try {
    bindSaveQueue(q, { draft: () => [{ op: "typing" }] });
    q.add([{ op: "one" }]);
    await until(() => q.state.state === "waiting");
    document.visibilityState = "hidden";
    heard.visibilitychange();
    assert.match(storage.getItem(q.slot), /"one"[\s\S]*"typing"/);
    signedIn = true;
    document.visibilityState = "visible";
    heard.visibilitychange();
    await until(() => !q.size);
    assert.equal(sent.length, 2);
    assert.equal(storage.length, 0);
  } finally { q.stop(); globalThis.addEventListener = was.add; globalThis.document = was.doc; }
});
