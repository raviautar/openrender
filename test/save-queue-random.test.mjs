// The save queue against everything that goes wrong, by seeded chance: several pages and an agent on one render, a server
// that hangs, breaks, loses answers, answers twice and late, stops halfway, has a full disk; pages that are closed, killed
// and opened again, one browser or storage that keeps nothing, versions put back, the trash, a clock that jumps. After each
// run every edit is in once and in its order, in the row it was made in, or its page was told it isn't.
//   SEEDS=200 FROM=1 node --test test/save-queue-random.test.mjs       more of them
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createApp } from "../lib/http.mjs";
import { createSaveQueue } from "../viewer/save-queue.js";
import { applySheetOps } from "../viewer/sheet-ops.js";
import { rebase, stillToSend } from "../viewer/sheet-follow.js";
import { ROOT, tempDirs } from "./helpers.mjs";

const SEEDS = Number(process.env.SEEDS) || 4, FROM = Number(process.env.FROM) || 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function chance(seed) { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function browserStorage() {
  const m = new Map();
  return { room: Infinity, get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k),
    setItem(k, v) { if (String(v).length > this.room) throw new Error("QuotaExceededError"); m.set(k, String(v)); } };
}

// The server, in this process so that its disk can fill up, behind a network that does what net says.
async function world(type) {
  const dirs = tempDirs();
  let app = null, port = 0;
  const w = { net: () => "ok", full: 0, late: [] };
  const up = async () => {
    app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false });
    await new Promise((r, no) => { app.server.once("error", no); app.server.listen(port, "127.0.0.1", r); });
    port = app.server.address().port;
    w.url = `http://127.0.0.1:${port}`;
  };
  const down = async () => { const a = app; app = null; if (a) { a.server.closeAllConnections?.(); await a.close(); } };
  await up();
  const raw = (p, o = {}) => fetch(w.url + p, { ...o, signal: undefined, headers: { "content-type": "application/json", connection: "close" } });
  const call = async (p, body, method = body ? "POST" : "GET") => { const r = await raw(p, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
  // What a page's fetch does. Its signal gives up the waiting, not the work.
  const asked = async (p, o) => {
    const given = new Promise((_, no) => o.signal?.addEventListener("abort", () => no(Object.assign(new Error("aborted"), { name: "AbortError" }))));
    given.catch(() => {});
    const how = w.net(o.body);
    const go = async () => {
      if (how === "gone") throw new TypeError("fetch failed");
      if (how === "broken") return new Response("bad gateway", { status: 502 });
      if (how === "ours") return new Response(JSON.stringify({ error: "it broke" }), { status: 500 });
      if (how === "hang") return new Promise(() => {});
      if (how === "slow") await sleep(30);
      const r = await raw(p, o), text = await r.text();
      if (how === "twice") w.late.push(() => raw(p, o).catch(() => {}));      // the same request once more, much later
      if (how === "lost") throw new TypeError("fetch failed");
      return new Response(text, { status: r.status });
    };
    return Promise.race([go(), given]);
  };
  Object.assign(w, { up, down, call, asked, dirs, get app() { return app; }, async stop() { await down(); dirs.cleanup(); } });
  w.id = (await call("/api/artifacts", { type, title: "T" })).body.id;
  return w;
}
// A disk with no room: every write of a file in the data folder fails.
const realOpen = fs.openSync;
function fullDisk(dir) { fs.openSync = (f, flags, ...a) => { if (String(f).startsWith(dir) && /w|a/.test(String(flags))) throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" }); return realOpen(f, flags, ...a); }; }
// A server that stops between writing an edit and noting that it did, or just before both.
const realRename = fs.renameSync;
function halfway(R) { fs.renameSync = (a, b) => { if (String(b).endsWith(".batches.json") && R() < 0.4) throw new Error("stopped"); return realRename(a, b); }; }
const roomAgain = () => { fs.openSync = realOpen; fs.renameSync = realRename; };

const rowsIn = (cells) => Math.max(0, ...Object.keys(cells).filter((a) => /^A\d+$/.test(a)).map((a) => Number(a.slice(1))));
const FAST = { wait: () => 4, timeout: () => 250 };
const MAYBE = "a window that keeps nothing was closed with it";      // it may have got there all the same
let count = 0;

// ---------- a sheet: each row has a name in A, each edit a column of its own. What is typed for a row has to be in it.

class SheetPage {
  constructor(w, storage, told) { Object.assign(this, { w, storage, told, client: `page-${++count}`, seq: 0, base: 0, run: null, stale: false, model: null, open: false }); }
  get at() { return `/api/artifacts/${this.w.id}/sheet`; }
  async start() {
    const say = (ops, why) => this.told(ops, why);
    this.q = createSaveQueue({
      url: `${this.at}/ops`, client: this.client, storeKey: "k", storage: this.storage, together: true, again: [409], fetch: this.w.asked, online: () => true, openNow: async () => new Set(this.w.open.map((p) => p.q.slot)), ...FAST,
      on: () => ({ seq: this.base, run: this.run, by: [this.client], ...(this.also ? { also: this.also } : {}) }),
      onSaved: (r) => { this.gone(r); if (r.run !== this.run || r.repeated || r.seq !== this.seq + 1) this.stale = true; this.run = r.run; this.seq = r.seq; if (!this.q.size && !this.stale) { this.base = this.seq; this.also = null; } },
      onRefused: (m, list) => { for (const b of list) say(b.ops, m); this.stale = true; },
    });
    const back = await this.q.recover();
    back.refusedOps.forEach((ops, i) => say(ops, back.refused[i]));
    for (const r of back.answers) this.gone(r);
    const first = (await this.w.call(this.at)).body;
    if (!first.book) return false;
    this.take(first);
    if (back.waiting.length) { this.also = rebase(back.waiting, first, this.client); this.q.keep(); }
    for (const ops of stillToSend(back.waiting)) try { applySheetOps(this.model, ops, { undo: false }); } catch {}
    return (this.open = true);
  }
  gone(r) { for (const a of r.gone || []) this.told([{ op: "gone", a }], "gone"); }
  take(d) { this.model = { book: d.book, sheets: d.sheets }; this.seq = this.base = d.seq; this.run = d.run; this.stale = false; this.also = null; }
  async read() { if (this.q.size) return; const d = (await this.w.call(this.at)).body; if (!this.q.size && d.book) this.take(d); }
  cells() { return this.model.sheets.s1.cells; }
  rowOf(name) { const a = Object.entries(this.cells()).find(([k, c]) => /^A\d+$/.test(k) && c.v === name); return a ? Number(a[0].slice(1)) : null; }
  do(ops) { ops = JSON.parse(JSON.stringify(ops)); let r; try { r = applySheetOps(this.model, ops, { undo: false }).results; } catch { return false; } this.q.add(ops.map((o, i) => (o.op === "sort" ? { op: "sort", sheet: "s1", ...r[i] } : o)).filter((o) => o.op !== "sort" || o.order)); return true; }
}
const colOf = (n) => { let s = ""; n++; while (n > 0) { s = String.fromCharCode(65 + ((n - 1) % 26)) + s; n = Math.floor((n - 1) / 26); } return s; };

async function sheetRun(seed) {
  const R = chance(seed), pick = (l) => l[Math.floor(R() * l.length)], w = await world("sheet"), told = new Map();
  const at = `/api/artifacts/${w.id}/sheet`, storage = browserStorage(), edits = [], rows = new Map(), dropped = new Set();
  const all = JSON.stringify, sorting = () => ({ range: `A${pick([1, 1, 2, 3])}:CZ200`, by: [{ col: "A", desc: R() < 0.5 }] });
  const tell = (ops, why) => { for (const o of ops) { if (o.op === "gone") continue; for (const v of (all(o).match(/[ek]\d+x/g) || [])) told.set(v, why); } if (ops.some((o) => o.op === "gone")) for (const o of ops) told.set(`cell ${o.a}`, why); };
  let mood = "ok", goneCells = 0, n = 0, shut = "it has no sheet";
  w.net = () => (mood === "ok" ? (R() < 0.15 ? pick(["lost", "slow", "twice", "gone"]) : "ok") : mood === "bad" ? pick(["gone", "broken", "hang", "lost", "ours", "slow", "twice"]) : mood);
  const log = [];
  const realNow = Date.now;
  let pages = [];
  Object.defineProperty(w, "open", { get: () => pages });
  const open = async (store = storage) => { const p = new SheetPage(w, store, (ops, why) => { if (ops[0].op === "gone") goneCells++; tell(ops, why); }); const ok = await p.start().catch((e) => { shut = `${e.stack} ${e.cause?.code || ""}`; return false; }); if (ok) pages.push(p); else p.q?.stop(); return ok ? p : null; };
  try {
    const names = Array.from({ length: 6 }, (_, i) => `k${++n}x`);
    for (const k of names) rows.set(k, "there");
    await w.call(`${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: names.map((k) => [k]) }] });
    await open(); await open();
    for (let i = 0; i < 70; i++) {
      const x = R(), p = pick(pages);
      if (x < 0.4 && p) {                                                     // type in a row
        const known = [...rows.keys()].map((k) => [k, p.rowOf(k)]).filter(([, r]) => r);
        if (!known.length) continue;
        const [k, r] = pick(known), e = `e${++n}x`;
        if (p.do([{ op: "cells.set", sheet: "s1", at: `${colOf(edits.length + 1)}${r}`, values: [[e]] }])) { edits.push({ e, k, page: p.client, private: p.storage !== storage }); log.push(`${i} ${p.client} types ${e} at ${k} (row ${r})`); }
      } else if (x < 0.52 && p) {                                              // a row of one's own, and its name
        const k = `k${++n}x`, r = 1 + Math.floor(R() * (1 + rowsIn(p.cells())));
        if (p.do([{ op: "rows.insert", sheet: "s1", at: r }])) { p.do([{ op: "cells.set", sheet: "s1", at: `A${r}`, values: [[k]] }]); rows.set(k, "made"); log.push(`${i} ${p.client} inserts ${k} at ${r}`); }
      } else if (x < 0.56 && p) {
        const known = [...rows.keys()].map((k) => [k, p.rowOf(k)]).filter(([, r]) => r);
        if (known.length < 4) continue;
        const [k, r] = pick(known);
        if (p.do([{ op: "rows.delete", sheet: "s1", at: r }])) { dropped.add(k); log.push(`${i} ${p.client} deletes ${k} at ${r}`); }
      } else if (x < 0.585 && p) {                                             // rows sorted by name
        if (rowsIn(p.cells()) > 2 && p.do([{ op: "sort", sheet: "s1", ...sorting() }])) log.push(`${i} ${p.client} sorts`);
      } else if (x < 0.66 && w.app && mood !== "full") {                       // an agent
        const now = (await w.call(at)).body;
        if (!now.sheets) continue;
        if (R() < 0.15) { await w.call(`${at}/ops`, { as: "agent", client: "agent", ops: [{ op: "sort", ...sorting() }] }); log.push(`${i} agent sorts`); continue; }
        const r = 1 + Math.floor(R() * (1 + rowsIn(now.sheets.s1.cells)));
        if (R() < 0.8) { const k = `k${++n}x`; rows.set(k, "agent"); const c = 1 + Math.floor(R() * 3); await w.call(`${at}/ops`, { as: "agent", client: "agent", on: { seq: now.seq, run: now.run, by: [] }, ops: [{ op: "rows.insert", at: r, count: c }, { op: "cells.set", at: `A${r}`, values: Array.from({ length: c }, (_, j) => [j ? `f${n}` : k]) }] }); log.push(`${i} agent inserts ${c} at ${r} ${k}`); }
        else { const k = now.sheets.s1.cells[`A${r}`]?.v; if (k) { dropped.add(k); await w.call(`${at}/ops`, { as: "agent", client: "agent", on: { seq: now.seq, run: now.run, by: [] }, ops: [{ op: "rows.delete", at: r }] }); log.push(`${i} agent deletes ${k} at ${r}`); } }
      } else if (x < 0.76) { roomAgain(); mood = pick(["ok", "ok", "bad", "gone", "broken", "full"]); if (mood === "full") fullDisk(w.dirs.dataDir); log.push(`${i} net ${mood}`); }
      else if (x < 0.8) { await w.down(); await sleep(5); await w.up(); log.push(`${i} server restarted`); }
      else if (x < 0.86 && p) {                                                // closed, properly or killed while put away
        const kill = R() < 0.4;
        if (kill) p.q.keep(); else p.q.leave();
        p.q.stop(); p.closed = true; pages = pages.filter((o) => o !== p); log.push(`${i} ${p.client} ${kill ? "killed" : "closed"}`);
        // nothing is kept for it: what wasn't in is lost with it, and it would have asked first
        if (p.storage !== storage) for (const b of p.q.pending) tell(b.ops, MAYBE);
      } else if (x < 0.93 && pages.length < 4) { const p2 = await open(R() < 0.25 ? { getItem: () => null, setItem() { throw new Error("no"); }, removeItem() {}, key: () => null, length: 0 } : storage); log.push(`${i} opened ${p2?.client}`); }
      else if (x < 0.95) { const off = Math.round((R() - 0.5) * 1e11); Date.now = () => realNow() + off; }
      else if (p && !p.q.size) await p.read().catch(() => {});
      if (R() < 0.5) await sleep(R() * 12);
      if (R() < 0.1) await w.late.shift()?.();
    }
    mood = "calm"; w.net = () => "ok"; roomAgain();
    if (!w.app) await w.up();
    while (w.late.length) await w.late.shift()();
    for (let i = 0; i < 400 && pages.some((p) => p.q.size); i++) { for (const p of pages) p.q.kick(); await sleep(10); }
    for (const p of pages) assert.equal(p.q.size, 0, `${p.client} is stuck: ${JSON.stringify(p.q.state)}`);
    const last = await open();                                                 // and a visit weeks later sends what closed pages left
    assert.ok(last, `the last page doesn't open: ${shut}`);
    for (let i = 0; i < 400 && last.q.size; i++) await sleep(10);
    const cells = Object.entries((await w.call(at)).body.sheets.s1.cells), rowName = new Map(cells.filter(([a]) => /^A\d+$/.test(a)).map(([a, c]) => [a.slice(1), c.v]));
    for (const { e, k } of edits) {
      const where = cells.filter(([, c]) => c.v === e);
      assert.ok(where.length <= 1, `${e} is in ${where.length} times`);
      if (where.length) { const row = rowName.get(/\d+/.exec(where[0][0])[0]); assert.ok(row === k || told.has(k) || (row == null && (told.has(k) || dropped.has(k))), `${e} was typed for ${k} and is in the row of ${row}`); assert.ok(!told.has(e) || told.get(e) === MAYBE, `${e} is in, and its page said it isn't: ${told.get(e)}`); }
      else assert.ok(told.has(e) || dropped.has(k) || goneCells > 0, `${e} for ${k} is lost without a word`);
    }
    const names2 = [...rowName.values()];
    for (const [k, how] of rows) {
      const times = names2.filter((v) => v === k).length;
      assert.ok(times <= 1, `row ${k} is in ${times} times`);
      if (!times) assert.ok(dropped.has(k) || told.has(k) || goneCells > 0, `row ${k} (${how}) is lost without a word`);
    }
    w.trace?.('{}', 0, JSON.stringify({ end: cells.map(([a, c]) => a + ' ' + c.v) }));
    const lastRow = Math.max(...[...rowName.keys()].map(Number)), blank = lastRow - rowName.size;
    assert.ok(blank <= [...told.keys()].filter((v) => /^k/.test(v)).length, `${blank} rows were put in twice`);
    last.q.stop();
  } catch (e) { throw new Error(`seed ${seed}: ${e.message}\n${log.join("\n")}`, { cause: e }); }
  finally { roomAgain(); Date.now = realNow; for (const p of pages) p.q.stop(); await w.stop(); }
}

// ---------- things with an id: a design's notes, a whiteboard's items, a deck's slides. Each is written by the page that
// made it, one text after the other; others take it away, put an older version back, or put the render in the trash.

const sticky = (text) => ({ kind: "sticky", x: 0, y: 0, w: 100, h: 100, text });
const THINGS = {
  design: { ops: "canvas/ops", read: "canvas", add: (id, text) => ({ op: "note.add", id, note: { text, x: 0, y: 0 } }), set: (id, text) => ({ op: "note.update", id, set: { text } }), remove: (id) => ({ op: "note.remove", id }),
    all: (j) => Object.entries(j.canvas.notes).map(([id, n]) => [id, n.text]) },
  whiteboard: { ops: "board/ops", read: "board", again: [409], add: (id, text) => ({ op: "item.add", id, item: sticky(text) }), set: (id, text) => ({ op: "item.update", id, set: { text } }), remove: (id) => ({ op: "item.remove", id }),
    all: (j) => Object.entries(j.board.items).map(([id, n]) => [id, n.text]) },
  slides: { ops: "deck/ops", read: "deck", add: (id, text) => ({ op: "slide.add", id, html: "<p>x</p>", notes: text }), set: (id, text) => ({ op: "slide.update", slide: id, notes: text }), remove: (id) => ({ op: "slide.remove", slide: id }),
    all: (j) => j.deck.slides.map((x) => [x.id, x.notes]) },
};

async function thingsRun(type, seed) {
  const R = chance(seed), pick = (l) => l[Math.floor(R() * l.length)], K = THINGS[type], w = await world(type), at = `/api/artifacts/${w.id}`, log = [];
  const things = new Map(), told = new Map(), removed = new Set(), realNow = Date.now, shared = browserStorage();      // id -> {page, texts: [], loose}
  let mood = "ok", n = 0, pages = [], trash = null;
  w.net = () => (mood === "ok" ? (R() < 0.15 ? pick(["lost", "slow", "twice", "gone"]) : "ok") : mood === "bad" ? pick(["gone", "broken", "hang", "lost", "ours", "slow", "twice"]) : "ok");
  const tell = (ops, why) => { for (const o of ops) told.set(`${o.id ?? o.slide} ${o.note?.text ?? o.item?.text ?? o.set?.text ?? o.notes ?? "gone"}`, why); };
  const open = async (store) => {
    const p = { client: `page-${++count}`, store };
    p.q = createSaveQueue({ url: `${at}/${K.ops}`, client: p.client, storeKey: "k", storage: store, again: K.again, fetch: w.asked, online: () => true, openNow: async () => new Set(pages.map((x) => x.q.slot)), ...FAST, onRefused: (m, list) => { for (const b of list) tell(b.ops, m); } });
    const back = await p.q.recover();
    back.refusedOps.forEach((ops, i) => tell(ops, back.refused[i]));
    pages.push(p);
    return p;
  };
  const agent = (ops) => w.call(`${at}/${K.ops}`, { as: "agent", client: "agent", ops });
  const there = async () => { const r = await w.call(`${at}/${K.read}`); return r.status === 200 ? K.all(r.body) : null; };
  try {
    await open(shared); await open(shared);
    for (let i = 0; i < 70; i++) {
      const x = R(), p = pick(pages), own = p && [...things].filter(([, t]) => t.page === p.client);
      if (x < 0.22 && p) { const id = `t${++n}x`, text = `${id}-0`; things.set(id, { page: p.client, texts: [text] }); p.q.add([K.add(id, text)]); log.push(`${i} ${p.client} adds ${id}`); }
      else if (x < 0.5 && own?.length) { const [id, t] = pick(own), text = `${id}-${t.texts.length}`; t.texts.push(text); t.loose = false; p.q.add([K.set(id, text)]); log.push(`${i} ${p.client} writes ${text}`); }
      else if (x < 0.54 && own?.length) { const [id, t] = pick(own); if (!removed.has(id)) { removed.add(id); t.page = null; p.q.add([K.remove(id)]); log.push(`${i} ${p.client} removes ${id}`); } }
      else if (x < 0.6 && w.app && mood !== "full" && mood !== "half" && !trash) {
        const now = await there();
        if (R() < 0.4 && now?.length) { const [id] = pick(now); removed.add(id); await agent([K.remove(id)]); log.push(`${i} agent removes ${id}`); }
        else { const id = `t${++n}x`; things.set(id, { page: null, texts: [`${id}-0`] }); await agent([K.add(id, `${id}-0`)]); log.push(`${i} agent adds ${id}`); }
      } else if (x < 0.63 && w.app && mood !== "full" && mood !== "half" && !trash) {          // an older version put back: what was written since is gone, but for what is still on its way
        const list = (await w.call(`${at}/versions`)).body, v = pick(Array.isArray(list) ? list : list.versions || []);
        if (!v) continue;
        await w.call(`${at}/versions/${v.id}/restore`, {});
        for (const t of things.values()) t.loose = t.gone = true;
        removed.clear();
        log.push(`${i} version ${v.id} put back`);
      } else if (x < 0.66 && w.app && mood !== "full" && mood !== "half") {
        if (!trash) { trash = (await w.call(at, null, "DELETE")).body.trashId; log.push(`${i} in the trash`); } else { const b = (await w.call(`/api/trash/${trash}/restore`, {})).body; assert.equal(b.id, w.id); trash = null; log.push(`${i} out of the trash`); }
      } else if (x < 0.76) { roomAgain(); mood = pick(["ok", "ok", "bad", "gone", "full", "half"]); if (mood === "gone") mood = "bad"; if (mood === "full") fullDisk(w.dirs.dataDir); if (mood === "half") halfway(R); log.push(`${i} net ${mood}`); }
      else if (x < 0.8) { await w.down(); await sleep(5); await w.up(); log.push(`${i} server restarted`); }
      else if (x < 0.86 && p) {
        const kill = R() < 0.4;
        if (kill) p.q.keep(); else p.q.leave();
        p.q.stop(); pages = pages.filter((o) => o !== p); log.push(`${i} ${p.client} ${kill ? "killed" : "closed"}`);
        if (p.store !== shared) for (const b of p.q.pending) tell(b.ops, MAYBE);
      } else if (x < 0.93 && pages.length < 4) { const p2 = await open(R() < 0.25 ? { getItem: () => null, setItem() { throw new Error("no"); }, removeItem() {}, key: () => null, length: 0 } : shared); log.push(`${i} opened ${p2.client}`); }
      else if (x < 0.95) { const off = Math.round((R() - 0.5) * 1e11); Date.now = () => realNow() + off; }
      if (R() < 0.5) await sleep(R() * 12);
      if (R() < 0.1) await w.late.shift()?.();
    }
    w.net = () => "ok"; roomAgain();
    if (!w.app) await w.up();
    if (trash) await w.call(`/api/trash/${trash}/restore`, {});
    for (let i = 0; i < 400 && pages.some((p) => p.q.size); i++) { for (const p of pages) p.q.kick(); await sleep(10); }
    for (const p of pages) assert.equal(p.q.size, 0, `${p.client} is stuck: ${JSON.stringify(p.q.state)}`);
    const last = await open(shared);
    for (let i = 0; i < 400 && last.q.size; i++) await sleep(10);
    while (w.late.length) await w.late.shift()();
    const now = await there(), ids = now.map(([id]) => id);
    assert.equal(new Set(ids).size, ids.length, `something is in twice: ${ids}`);
    for (const [id, t] of things) {
      const is = now.find(([x]) => x === id), why = (text) => told.get(`${id} ${text}`);
      if (!is) { assert.ok(removed.has(id) || t.gone || t.texts.every((x, i) => why(x) || (i && why(t.texts[0]))) || why(t.texts[0]) || why(t.texts.at(-1)), `${id} is lost without a word`); continue; }
      if (removed.has(id)) assert.ok(told.has(`${id} gone`) || t.loose || why(t.texts[0]), `${id} was removed and is there`);
      // The last text its page wrote, but for those it was told are not in.
      const may = t.texts.filter((x, i) => t.loose || (why(x) === MAYBE ? true : !why(x) && !t.texts.slice(i + 1).some((y) => !why(y))));
      assert.ok(may.includes(is[1]), `${id} says ${is[1]}, and should say ${may.join(" or ")}`);
    }
    last.q.stop();
  } catch (e) { throw new Error(`seed ${seed}: ${e.message}\n${log.join("\n")}`, { cause: e }); }
  finally { roomAgain(); Date.now = realNow; for (const p of pages) p.q.stop(); await w.stop(); }
}

async function quietly(fn) {
  const say = console.error;
  console.error = () => {};
  try { for (let s = FROM; s < FROM + SEEDS; s++) await fn(s); } finally { console.error = say; }
}
test("a sheet: every edit in once, in its own row, or its page told", () => quietly(sheetRun));
for (const type of Object.keys(THINGS)) test(`a ${type}: every edit in once and in order, or its page told`, () => quietly((s) => thingsRun(type, s)));
