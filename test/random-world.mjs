// People, two windows of one of them and an agent on one render at the same time, in random orders from a seed. Not a
// test by itself: the *-random.test.mjs files bring what a page of their kind does (a page's own code from viewer/) and
// this brings the rest, all of it by the seed's chance and nothing by the clock:
//   the server    lib/http.mjs answering in this process, stopped and started again in between; or the hosted site's
//                 (site/lib/supabase/host.mjs), two instances over one stand-in database that loses writes and answers
//   the network   every request and every answer of a page waits until it is its turn: in any order, lost on the way
//                 there or back, answered twice and late; a page without a connection
//   the pages     opened, closed, killed while put away, reloaded; two in one browser's storage, one that keeps nothing
// After every write of the server: what went and what came in is what that write's edits say. At the end everybody shows
// what the server has, and every word typed is there once, or somebody took it out, or its page was told it isn't in.
//
// Words are w1x, w2x, ...: found again in whatever file they are in. Names of pages and the like are p1x (they may stand
// in several places).
import { AsyncLocalStorage } from "node:async_hooks";
import { Readable, Writable } from "node:stream";
import fs from "node:fs";
import path from "node:path";
import { createApp } from "../lib/http.mjs";
import { ROOT, tempDirs } from "./helpers.mjs";
import { fakeDb } from "./fake-supabase.mjs";

process.env.OPENRENDER_FSYNC = "0";      // thousands of writes: on the disk's own time
export const SEEDS = Number(process.env.SEEDS) || 0, FROM = Number(process.env.FROM) || 1;
const FAR = 2 ** 30;                      // a timer that never runs here: the seed says when

export function chance(seed) {
  let a = (seed * 2654435761) >>> 0;
  const R = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  R.pick = (l) => l[Math.floor(R() * l.length)];
  R.int = (n) => Math.floor(R() * n);
  R.some = (l, most = 3) => { const from = [...l], out = []; for (let n = 1 + R.int(most); n > 0 && from.length; n--) out.push(...from.splice(R.int(from.length), 1)); return out; };
  // R.of([[weight, value], ...])
  R.of = (list) => { let x = R() * list.reduce((n, [w]) => n + w, 0); for (const [w, v] of list) if ((x -= w) < 0) return v; return list.at(-1)[1]; };
  return R;
}
export const wordsOf = (x) => String(typeof x === "string" ? x : JSON.stringify(x ?? "")).match(/\bw\d+x/g) || [];
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const ticks = async (n = 2) => { while (n--) await new Promise((r) => setImmediate(r)); };
export const same = (a, b) => canon(a) === canon(b);
const canon = (v) => JSON.stringify(v, (_, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

function browserStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, all: m };
}
const keepsNothing = () => ({ keeps: false, length: 0, key: () => null, getItem: () => null, setItem() { throw new Error("QuotaExceededError"); }, removeItem() {}, all: new Map() });

// ---------- the server, asked in this process

class Answer extends Writable {
  constructor() { super(); Object.assign(this, { statusCode: 200, headers: {}, chunks: [], headersSent: false }); this.done = new Promise((r) => { this.on("finish", r); this.on("close", r); }); }
  setHeader(k, v) { this.headers[k.toLowerCase()] = v; }
  getHeader(k) { return this.headers[k.toLowerCase()]; }
  removeHeader(k) { delete this.headers[k.toLowerCase()]; }
  writeHead(status, a, b) { this.statusCode = status; Object.assign(this.headers, typeof a === "object" ? a : b); this.headersSent = true; return this; }
  _write(chunk, enc, cb) { this.headersSent = true; this.chunks.push(Buffer.from(chunk, enc)); cb(); }
}
const SECRET = "only-this-test-may-ask-this-server";      // (no port of its own to be known by)
async function answerOf(app, method, url, headers, body) {
  const req = Object.assign(Readable.from(body?.length ? [body] : []), { method, url, headers: { host: "127.0.0.1", "x-openrender-secret": SECRET, ...headers }, socket: { remoteAddress: "127.0.0.1", setTimeout() {} } }), res = new Answer();
  app.server.emit("request", req, res);
  await res.done;
  return { status: res.statusCode, text: Buffer.concat(res.chunks).toString("utf8") };
}

const inServer = new AsyncLocalStorage();
const realTimeout = globalThis.setTimeout;
// The hosted code waits a moment before it asks again: not here.
globalThis.setTimeout = (fn, ms, ...a) => realTimeout(fn, inServer.getStore() && ms > 1 && ms <= 1000 ? 0 : ms, ...a);

// A page's stream of events (lib/events.mjs), held by this process.
const quiet = () => ({ socket: { setTimeout() {}, setNoDelay() {}, setKeepAlive() {} }, on() {} });
function listener(tell) {
  const bye = [];
  return { writableLength: 0, writeHead() {}, flushHeaders() {}, on(t, fn) { if (t === "close") bye.push(fn); }, end() { for (const fn of bye.splice(0)) fn(); }, destroy() { this.end(); }, write(m) { const d = /^id: .*\ndata: (.*)\n\n$/s.exec(m); if (d) tell(JSON.parse(d[1])); } };
}

// A render's server: ask(method, url, body, headers) -> {status, text}; onWrite(before files, after files, request) after
// each write of the render's folder or row; files(): what it holds now.
async function localServer({ type, tell }) {
  const dirs = tempDirs();
  let app;
  const up = () => { app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false, browser: null, secret: SECRET }); app.hub.connect(quiet(), listener(tell)); };
  up();
  let id = null;
  const read = () => {
    const out = {}, root = path.join(dirs.dataDir, "artifacts", id);
    const walk = (d, pre) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const rel = pre + e.name; if (e.isDirectory()) { if (!/^\.(versions|kept|agent-history|sheet-history|dash-history)$|^\.history$/.test(e.name)) walk(path.join(d, e.name), rel + "/"); } else if (/\.(json|md|html|css|js|csv)$/.test(e.name)) out[rel] = fs.readFileSync(path.join(d, e.name), "utf8"); } };
    walk(root, "");
    return out;
  };
  const S = {
    onWrite: null,
    async ask(method, url, body, headers = {}, req = {}) {
      const before = id && method !== "GET" ? read() : null;
      const r = await inServer.run({ req }, () => answerOf(app, method, url, { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body ? Buffer.from(body) : null));
      Object.assign(req, { text: r.text, status: r.status });
      if (before) S.onWrite?.(before, read(), req);
      return r;
    },
    files: () => read(),
    async restart() { await app.close(); up(); },
    async stop() { await app.close(); dirs.cleanup(); },
    twoAtOnce: false,
  };
  const made = JSON.parse((await S.ask("POST", "/api/artifacts", JSON.stringify({ type, title: "T" }))).text);
  id = S.id = made.id;
  S.updatedAt = () => { try { return JSON.parse(read()["artifact.json"]).updatedAt; } catch { return null; } };
  return S;
}
async function hostedServer({ type, R }) {
  const { createHost } = await import("../site/lib/supabase/host.mjs");
  const dirs = tempDirs(), db = fakeDb(), hosts = [], user = { id: "ann", email: "ann@example.invalid", name: "ann" };
  const ctx = { supabase: db.client("ann"), user };
  let made = 0;
  const newHost = () => createHost({ repoRoot: ROOT, tmpRoot: path.join(dirs.base, `host-${++made}`) });
  hosts.push(newHost(), newHost());
  const revs = new Map();      // rev -> {content, req}
  let last = 0, calm = false;
  const log = console.log; console.log = (...a) => (/^renders: /.test(a[0]) ? undefined : log(...a));
  db.H.wait = async () => { if (!calm) await ticks(R.int(4)); };
  db.H.before = (i) => (!calm && i.op === "update" && i.values?.content && R() < 0.02 ? "TypeError: fetch failed" : !calm && R() < 0.005 ? "TypeError: fetch failed" : null);
  db.H.after = (i) => {
    const row = db.rows[0], c = i.values?.content;
    if (i.op === "update" && c && row?.content?.saves?.includes(c.saves?.at(-1))) revs.set(i.values.rev, { content: clone(c), req: inServer.getStore()?.req });
    return !calm && i.op === "update" && c && R() < 0.03 ? "TypeError: fetch failed" : null;
  };
  const filesOf = (content) => ({ ...content.files });
  const S = {
    onWrite: null,
    async ask(method, url, body, headers = {}, req = {}) {
      const host = R.pick(hosts);
      const r = await inServer.run({ req }, () => host.handle({ method, url, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? Buffer.from(body) : null }, ctx));
      Object.assign(req, { text: r.body.toString("utf8"), status: r.status });
      return { status: r.status, text: req.text };
    },
    // The writes that landed since, in the order the database took them.
    landed() {
      for (let k = last + 1; revs.has(k); k++) { const was = revs.get(k - 1), now = revs.get(k); S.onWrite?.(was ? filesOf(was.content) : {}, filesOf(now.content), now.req || {}); last = k; revs.delete(k - 2); }
    },
    files: () => filesOf(db.rows[0].content),
    updatedAt: () => db.rows[0].updated_at,
    async restart() { const i = R.int(2), h = hosts[i]; hosts[i] = newHost(); await h.close(); },
    async stop() { console.log = log; for (const h of hosts) await h.close(); dirs.cleanup(); },
    calm() { calm = true; }, twoAtOnce: true, db,
  };
  calm = true;
  S.id = JSON.parse((await S.ask("POST", "/api/artifacts", JSON.stringify({ type, title: "T" }))).text).id;
  last = db.rows[0].rev;
  revs.set(last, { content: clone(db.rows[0].content) });
  S.rough = () => { calm = false; };
  return S;
}

// What a page says with nobody else about: that it couldn't be reached, or that all is well.
const NO_FAULT = /fetch failed|bad gateway|\b502\b|can't be read right now|(^|: )closed$|^Saved what was left from your last visit$|^Tab deleted$|(its two ends are on different pages now|so it is in no section)$| had just (put|named) /i;

// ---------- a run

// K, what a kind brings:
//   type, ops: the address its edits go to, about a render ("board/ops")
//   start(R, word, name): the ops that fill it first
//   open(w, p): a page of it: {start(), edit(R) -> edit | null, undo(), redo(), again(), hear(events), poll(updatedAt),
//               refresh(), leave(), kill(), stop(), busy(), shown()}, its queue calling p.add's
//   agent(w, R): what an agent does
//   whole: its saves hold a whole text, not ops: what is there is held against what was typed at the end only (end)
//   parse(files) -> its state as a page holds it; check(state) -> what is broken in it; alike(shown, state)
//   others(before, after, ops) -> what changed that the ops don't speak of
// An edit is {ops, adds, removes, copies, label}: the words it brings, takes out on purpose, and has twice from now on.
// alone: one page at a time and no agent. Nobody else writes, so nothing may be refused, put beside or said to have changed:
// only the page's own saves, still on their way or left by its last visit, can have come between.
export async function randomRun(K, seed, { hosted = false, steps = 70, log = [], alone = false } = {}) {
  const R = chance(seed), w = { R, K, pages: [], flight: [], agent: null, seed, alone };
  let nWord = 0, nName = 0, nPage = 0;
  const made = [];                        // [{b, id}]: the batches of the pages' queues, and the id each was noted by
  const batches = new Map();              // id -> {page, adds, removes, copies, undo, text, status, told}
  const mustSay = [];                     // words that went unseen with an edit, which its page has to say: {x, ids, page, label, n}
  w.batchesOf = (p, label) => [...batches.values()].filter((e) => e.page === p && e.label.includes(label));
  const twice = new Set();                // words that were copied: may be in more than once
  const typed = new Map();                // word -> who typed it
  Object.assign(w, { typed, twice });
  const faults = [];
  const say = (s) => log.push(s);
  w.say = say;
  w.word = () => `w${++nWord}x`;
  w.name = () => `p${++nName}x`;
  w.hosted = hosted;
  const server = w.server = hosted ? await hostedServer({ type: K.type, R: chance(seed + 7e6) }) : await localServer({ type: K.type, tell: (e) => { for (const p of w.pages) if (p.hears) p.heard.push(e); } });
  w.id = server.id;
  const at = w.at = `/api/artifacts/${w.id}`;
  const direct = w.direct = async (method, p, body, headers, req = {}) => { Object.assign(req, { method, url: p }); for (const x of req.edit?.adds || []) typed.set(x, "an agent"); const r = await server.ask(method, p.startsWith("/") ? p : `${at}/${p}`, body ? JSON.stringify(body) : null, headers, req); server.landed?.(); let j = null; try { j = JSON.parse(r.text); } catch {} return { status: r.status, body: j, text: r.text }; };

  // ---------- every write, held against its edits
  const listsOf = (files) => { try { const b = JSON.parse(files[".batches.json"]); return { in: new Set([...(b.sent || []), ...(b.left || []), ...(b.last || []).map(([, x]) => x)]), no: new Set((b.refused || []).map(([x]) => x)) }; } catch { return { in: new Set(), no: new Set() }; } };
  const count = (words) => { const m = new Map(); for (const x of words) m.set(x, (m.get(x) || 0) + 1); return m; };
  // Several edits in one request go by an id of its own (save-queue.js together).
  const units = new Map();
  const noteUnits = (p, body) => {
    let j = null; try { j = JSON.parse(body); } catch { return; }
    const from = (list) => { for (const x of list || []) if (x?.parts) units.set(x.id, x.parts.map((q) => q.id)); };
    from(j?.batches);
    if (!j?.joined || units.has(j.batch)) return;
    const now = (p.Q?.pending || []).filter((b) => b.unit?.id === j.batch).flatMap((b) => (b.parts ? b.parts.map((x) => x.id) : [b.id]));
    if (now.length) units.set(j.batch, now); else for (let i = 0; i < p.storage.length; i++) try { from(JSON.parse(p.storage.getItem(p.storage.key(i))).batches); } catch {}
  };
  const wordsIn = (files) => count(Object.entries(files).filter(([f]) => !/^\.|(^|\/)\.|^comments\.json$/.test(f)).flatMap(([, t]) => wordsOf(t)));
  // An edit the page sent again without what was deleted meanwhile (save-queue.js amend) goes by another id.
  // Two windows may hold the same one, kept by an earlier visit: each sends it again under an id of its own.
  const firstOf = new Map();
  const amended = () => { for (const m of made) if (m.b.id !== m.id) { const e = batches.get(m.id) || firstOf.get(m.id); firstOf.set(m.id, e); if (e && e.status !== "in") { batches.delete(m.id); batches.set(m.b.id, Object.assign(e, { id: m.b.id, text: JSON.stringify(m.b.ops), status: "sent" })); } m.id = m.b.id; } };
  server.onWrite = (was, now, req) => {
    if (K.whole) { faults.push(...K.check(K.parse(now)).map((m) => `after ${req.method} ${req.url}: ${m}`)); K.wrote?.(w, was, now, req); if (process.env.TRACE) say(`      in: ${req.page || "agent"} ${req.method} ${req.url} ${String(req.body || "").slice(0, 300)}`); return; }
    amended();
    const a = listsOf(was), b = listsOf(now);
    const ids = [...b.in].filter((x) => !a.in.has(x)).flatMap((x) => units.get(x) || [x]).filter((x) => batches.has(x)), no = [...b.no].filter((x) => !a.no.has(x) && batches.has(x));
    const edits = ids.map((x) => batches.get(x));
    for (const x of no) batches.get(x).status = "refused";
    for (const e of edits) { if (e.status === "in") faults.push(`${e.label} is applied twice`); e.status = "in"; }
    if (req.edit && !ids.length && !(req.status >= 400)) edits.push(req.edit);
    const before = wordsIn(was), after = wordsIn(now);
    const note = req.text || "";
    for (const [x] of before) {
      if (after.has(x)) continue;
      const by = edits.find((e) => e.removes.includes(x) || (e.undo && wordsOf(e.text).includes(x)));
      const said = !by && (K.said?.(note, x) && !edits[0]?.page || /went with|meanwhile|is removed: |"replaced"/.test(note) || (/"batches":/.test(req.body || "") && edits.length > 1));
      // (a kind whose page finds that out from the answer: it has to say so then)
      if (!by && !said && K.canTell && !K.canTell(w, was, req)) continue;
      if (!by && !said && K.tells && edits[0]?.page) { mustSay.push({ x, ids: edits.map((e) => e.id), page: edits[0].page, label: edits.map((e) => e.label).join(", ") }); continue; }
      if (!by && !said) faults.push(`${x} (${typed.get(x)}) went with ${edits.map((e) => e.label).join(", ") || `${req.method} ${req.url}`}, which doesn't say so`);
    }
    for (const e of edits) {
      for (const x of e.copies) twice.add(x);
      const gone = /"gone":\[/.test(note) && e.page;          // (cells whose rows are gone: the page has to say so)
      if (gone) for (const x of e.adds) if (!after.has(x)) mustSay.push({ x, ids: edits.map((o) => o.id), page: e.page, label: e.label });
      if (!gone) for (const x of e.adds) if (!after.has(x) && !w.saidGone?.has(x) && !edits.some((o) => o !== e && (o.removes.includes(x) || o.undo)) && ![...note.matchAll(/connector (\S+) is removed/g)].some(([, id]) => e.text.includes(`"${id}"`))) faults.push(`${x} of ${e.label} isn't in, though it was saved`);
    }
    for (const [x, n] of after) if (n > Math.max(1, before.get(x) || 0) && !twice.has(x)) faults.push(`${x} is in ${n} times after ${edits.map((e) => e.label).join(", ") || `${req.method} ${req.url}`}`);
    if (!edits.length && !same(strip(was), strip(now))) faults.push(`${req.method} ${req.url} (${req.body?.slice?.(0, 200)}) changed it, and no edit of anybody was in it`);

    K.written?.(w, now, req, edits);
    const s0 = K.parse(was), s1 = K.parse(now);
    faults.push(...K.check(s1).map((m) => `after ${edits.map((e) => e.label).join(", ")}: ${m}`));
    if (edits.length && K.others) faults.push(...K.others(s0, s1, edits.map((e) => e.text).join(" "), note).map((m) => `${edits.map((e) => e.label).join(", ")} changed something else: ${m}`));
    if (process.env.TRACE) say(`      in: ${ids.join(" ")}${no.length ? ` refused: ${no.join(" ")}` : ""}${ids.length || no.length ? "" : ` (${req.method} ${req.url} ${String(req.body).slice(0, 120)})`}`);
  };
  const strip = (files) => Object.fromEntries(Object.entries(files).filter(([f]) => !/(^|\/)\.|^artifact\.json$|^comments\.json$/.test(f)));

  // ---------- the network of a page
  function net(p) {
    const send = (method, url, body, o = {}) => new Promise((resolve, reject) => {
      const f = { page: p, method, url, body, resolve, reject, stage: "out", ms: 0 };
      f.req = { method, url, body, page: p.name };
      if (method === "POST") noteUnits(p, body);
      if (o.keepalive) f.keep = true;
      o.signal?.addEventListener("abort", () => { reject(Object.assign(new Error("aborted"), { name: "AbortError" })); f.gone = true; });
      w.flight.push(f);
    });
    const response = ({ status, text }) => ({ ok: status < 300, status, statusText: "", json: async () => JSON.parse(text), text: async () => text });
    p.fetch = (url, o = {}) => send(o.method || "GET", url, o.body ?? null, o).then(response);
    p.get = async (url) => { const r = await p.fetch(url.startsWith("/") ? url : `${at}/${url}`); if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status }); return r.json(); };
  }
  const later = [];                        // the same requests once more, much later
  async function deliver(f) {
    const p = f.page;
    if (f.stage === "back") {
      w.flight.splice(w.flight.indexOf(f), 1);
      if (f.gone || p.closed) return;
      if (p.offline || R() < 0.05) { if (!hosted && f.method === "GET") p.hears = false; f.reject(new TypeError("fetch failed")); return; }
      arrived(p, f);
      f.resolve(f.answer);
      return;
    }
    // (on a computer's own server a read fails only when the server is away: its events stop then too, and start again)
    const cut = () => { if (!hosted && f.method === "GET") p.hears = false; };
    if (p.offline || R() < 0.05) { cut(); w.flight.splice(w.flight.indexOf(f), 1); f.reject(new TypeError("fetch failed")); if (process.env.TRACE) say(`      lost: ${f.method} ${f.url} of ${p.name}`); return; }
    f.stage = "there";
    if (R() < 0.02) { cut(); f.answer = { status: 502, text: "bad gateway" }; }
    else {
      f.answer = await server.ask(f.method, f.url, f.body, {}, f.req);
      if (f.method === "POST" && R() < 0.06) later.push(f);
    }
    f.stage = "back";
  }
  // What the page is told of its edits: a refusal is an answer that says no.
  function arrived(p, f) {
    if (f.method === "POST" && f.answer.status < 300 && mustSay.length) {
      let q = null; try { q = JSON.parse(f.body); } catch {}
      const again = /"repeated":true/.test(f.answer.text);
      for (const m of mustSay) if (m.n == null && (units.get(q?.batch) || [q?.batch]).some((x) => m.ids.includes(x))) { if (again) m.gone = true; else m.n = p.toasts.length; }      // (the first answer was lost: nothing is left to say it from)
    }
    if (f.method !== "POST" || f.answer.status < 400 || f.answer.status >= 500) return;
    let j = null; try { j = JSON.parse(f.answer.text); } catch {}
    if (j?.again || [401, 408, 425, 429].includes(f.answer.status)) return;
    let b = null; try { b = JSON.parse(f.body); } catch {}
    if (b?.batch && batches.has(b.batch)) p.owes.push({ e: batches.get(b.batch), n: p.toasts.length });          // (another window may have it too: each says so itself)
  }

  function noteBatch(p, id, ops, e) {
    p.last = { id, page: p, adds: e.adds || [], removes: e.removes || [], copies: e.copies || [], undo: !!e.undo, label: `${p.name}'s ${e.label || "?"}`, text: JSON.stringify(ops), status: "sent", private: p.private };
    batches.set(id, p.last);
    for (const x of e.adds || []) typed.set(x, `${p.name}, ${e.label}`);
    if (process.env.TRACE) say(`      ${id}: ${JSON.stringify(ops).slice(0, 700)}`);
  }
  // ---------- pages
  const mine = browserStorage(), hers = process.env.ONE ? mine : browserStorage();      // (ONE=1: all the windows are one person's)
  w.slots = () => new Set(w.pages.filter((p) => !p.closed).map((p) => p.slot).filter(Boolean));
  // A hosted page's look for changes, every few seconds: one that fails is made again at the next.
  const look = (p) => { Promise.resolve(p.on.poll(server.updatedAt())).catch(() => {}); };
  async function open({ storage = R.pick([mine, mine, hers]), session = browserStorage(), again = "" } = {}) {
    const p = { name: `page-${++nPage}`, storage, session, private: storage.keeps === false, toasts: [], owes: [], heard: [], hears: true, offline: false, closed: false, ready: false };
    if (!again && !alone && R() < 0.08) { p.storage = keepsNothing(); p.private = true; }
    p.client = p.name;
    p.toast = (m) => { p.toasts.push(String(m)); if (process.env.TRACE) say(`      ${p.name} says: ${m}`); if (alone && !NO_FAULT.test(m) && !K.fine?.(w, m) && ![...batches.values()].some((b) => b.status === "refused" && ownGone(b))) faults.push(`${p.name}, all alone, says: ${m}`); return { remove() {} }; };
    p.queue = { fetch: (...a) => p.fetch(...a), storage: p.storage, openNow: async () => w.slots(), online: () => !p.offline, wait: () => FAR, timeout: () => FAR };
    net(p);
    p.see = null;
    // Each batch the page puts in its queue, with the edit it is of.
    p.noted = (Q) => {
      const add = Q.add, recover = Q.recover;
      Q.recover = async () => { const back = await recover(); made.push(...back.waiting.filter((b) => batches.has(b.id)).map((b) => ({ b, id: b.id }))); return back; };
      p.slot = Q.slot;
      p.Q = Q;
      Q.add = (ops, meta, id) => {
        const b = add(ops, meta, id);
        noteBatch(p, b.id, ops, p.now || {});
        made.push({ b, id: b.id });
        return b;
      };
    };
    // Killed in the middle of typing: what was typed is kept as a batch of its own.
    p.keep = (Q, ops, e) => {
      Q.keep(ops);
      const kept = JSON.parse(p.storage.getItem(p.slot) || "null")?.batches.at(-1);
      if (ops?.length && kept && JSON.stringify(kept.ops) === JSON.stringify(ops)) noteBatch(p, kept.id, ops, { ...e, label: `${e.label} when it was killed` });
    };
    w.pages.push(p);
    say(`${p.name} opened${again}${p.private ? ", keeps nothing" : p.storage === mine ? "" : ", another person's"}`);
    p.on = K.open(w, p);
    p.starting = (async () => p.on.start())().then(() => { p.ready = true; }, (e) => { if (process.env.TRACE) say(`      ${p.name} couldn't open: ${e.stack}`); p.failed = e; });
    return p;
  }
  function shut(p, how) {
    if (how === "killed") { p.on.kill(); } else p.on.leave();
    p.on.stop();
    p.closed = true;
    for (const f of w.flight) if (f.page === p && f.stage === "out" && !f.keep && R() < 0.5) f.gone = "never";       // a closed page's requests may still get there
    w.flight = w.flight.filter((f) => { if (f.gone === "never") { f.reject(new TypeError("closed")); return false; } return true; });
    if (p.private) for (const e of batches.values()) if (e.page === p && e.status === "sent") e.status = "maybe";
    w.pages = w.pages.filter((x) => x !== p);
    say(`${p.name} ${how}`);
  }
  // Alone, an edit of something the page itself had just deleted is refused, and that is as it should be.
  const ownGone = (e) => (e.text.match(/"[\w-]+"/g) || []).some((x) => [...batches.values()].some((b) => b !== e && b.page === e.page && new RegExp(`"op":"[^"]*(remove|delete|undo\\.added)[^"]*"[^{}]*${x}`).test(b.text)));
  // Its page sent the words of a refused edit again by itself, on what the server has: those are followed then.
  const sentAgain = (e) => e.adds.length > 0 && [...batches.values()].some((b) => b !== e && b.page === e.page && b.status !== "refused" && e.adds.every((x) => b.text.includes(x)));
  const settleToasts = () => {
    for (const m of mustSay.splice(0)) { if (m.gone || m.page.closed) continue; if (m.n == null) mustSay.push(m); else if (!m.page.toasts.slice(m.n).some((t) => K.tells.test(t))) { if (m.waits) faults.push(`${m.x} (${typed.get(m.x)}) went with ${m.label}, which doesn't say so`); else mustSay.push(Object.assign(m, { waits: true })); } }
    for (const p of w.pages) if (p.ready || p.failed) { for (const o of p.owes.splice(0)) { const { e, n } = o; if (e.told || e.status !== "refused") continue; if (p.toasts.length > n) e.told = true; else if (sentAgain(e)) continue; else if (p.ready && p.on.busy()) p.owes.push(o); else faults.push(`${e.id} (${e.label}) was refused, and ${p.name} says nothing`); } } };

  try {
    const first = K.start(R, w);
    for (const x of first.adds || []) typed.set(x, "there from the start");
    for (const [m, u, b] of first.calls || []) { const c = await direct(m, u, b); if (c.status >= 300) throw new Error(`the start was refused: ${c.text}`); }
    if (first.ops) { const r = await direct("POST", K.ops, { ops: first.ops }, {}, { edit: { id: "start", adds: [], removes: [], copies: [], label: "the start", text: JSON.stringify(first.ops) } });
    if (r.status !== 200) throw new Error(`the start was refused: ${JSON.stringify(r.body)}`); }
    server.rough?.();
    await open({ storage: mine }); if (!alone) await open({ storage: R.pick([mine, hers]) });
    for (let i = 0; i < steps; i++) {
      const up = w.pages.filter((p) => p.ready && !p.closed), p = up.length ? R.pick(up) : null, x = R();
      if (x < 0.40 && w.flight.length) {
        const some = w.flight.filter((f) => f.stage !== "there");
        const one = R.pick(some), two = server.twoAtOnce && R() < 0.4 ? R.pick(some.filter((f) => f !== one)) : null;
        if (one) await Promise.all([deliver(one), ...(two ? [deliver(two)] : [])]);
        server.landed?.();
      } else if (x < 0.62 && p) {
        const e = p.on.edit(R);
        if (e) say(`${i} ${p.name} ${e}`);
      } else if (x < 0.68 && p) { const e = R() < 0.65 ? p.on.undo() : p.on.redo(); if (e) say(`${i} ${p.name} ${e}`); }
      else if (x < 0.76) { if (alone) continue; const e = await K.agent(w, R, { fresh: hosted }); if (e) say(`${i} agent ${e}`); }
      else if (x < 0.84 && p) {
        if (hosted) { say(`${i} ${p.name} looks`); look(p); }
        else if (!p.hears) { if (p.offline) continue; p.hears = true; p.heard.length = 0; p.on.refresh(); say(`${i} ${p.name} hears again`); }
        else if (R() < 0.1) p.hears = false;
        else if (p.heard.length) p.on.hear(p.heard.splice(0, 1 + R.int(p.heard.length)));
      }
      else if (x < 0.89 && p) p.on.again();
      else if (x < 0.92 && p) { p.offline = !p.offline; if (p.offline) p.hears = false; say(`${i} ${p.name} ${p.offline ? "offline" : "online"}`); }
      else if (x < 0.935) { await Promise.all(w.flight.filter((f) => f.stage === "there")); await server.restart(); w.restarts = (w.restarts || 0) + 1; if (w.agent) w.agent.old = true; for (const q of w.pages) q.hears = false; say(`${i} server restarted`); }
      else if (x < 0.96 && p) { const how = R() < 0.4 ? "killed" : "closed", re = alone || R() < 0.5; shut(p, how); if (re) await open({ storage: p.storage, session: how === "killed" ? undefined : p.session, again: ` (${p.name} reloaded)` }); }
      else if (x < 0.98 && w.pages.length < (alone ? 1 : 4)) await open(alone ? { storage: mine } : {});
      else if (later.length) { const f = later.shift(); await server.ask(f.method, f.url, f.body, {}, f.req); server.landed?.(); say(`${i} a request of ${f.page.name} once more`); }
      await ticks();
      settleToasts();
      for (const q of [...w.pages]) if (q.failed) { q.on.stop(); q.closed = true; w.pages = w.pages.filter((o) => o !== q); say(`${q.name} couldn't open`); }
      settleToasts();
      if (faults.length) throw new Error(faults.join("\n"));
    }

    // ---------- and then it is quiet: everything arrives, everybody hears of everything
    say("quiet");
    server.calm?.();
    const drain = async () => {
      for (let n = 0; n < 4000; n++) {
        const f = w.flight.find((o) => o.stage !== "there");
        if (!f) { await ticks(); if (!w.flight.length) return; continue; }
        if (f.stage === "back") { w.flight.splice(w.flight.indexOf(f), 1); if (!f.gone && !f.page.closed) { arrived(f.page, f); f.resolve(f.answer); } }
        else { f.stage = "there"; f.answer = await server.ask(f.method, f.url, f.body, {}, f.req); server.landed?.(); f.stage = "back"; }
        await ticks(1);
      }
      throw new Error("it never gets quiet");
    };
    for (const p of w.pages) { p.offline = false; if (p.ready) p.on.finish?.(); }
    const rest = async () => {
      for (let n = 0; n < 60; n++) {
        await drain();
        const busy = w.pages.filter((p) => p.ready && p.on.busy());
        if (!busy.length) break;
        for (const p of busy) p.on.again();
        await ticks();
      }
      settleToasts();
      for (const p of [...w.pages]) if (!p.ready || p.failed) { p.on.stop(); p.closed = true; w.pages = w.pages.filter((o) => o !== p); say(`${p.name} couldn't open`); }
      settleToasts();
    };
    await rest();
    for (const f of later.splice(0)) { await server.ask(f.method, f.url, f.body, {}, f.req); server.landed?.(); }
    // what closed pages left comes with the next visit of each person
    const last = [await open({ storage: mine, session: browserStorage(), again: " (weeks later)" }), await open({ storage: hers, session: browserStorage(), again: " (weeks later)" })];
    await rest();
    for (const p of last) p.on.look?.();
    await rest();
    for (let n = 0; n < 3; n++) {
      for (const p of w.pages) { if (hosted) look(p); else if (!p.hears) { p.hears = true; p.heard.length = 0; p.on.refresh(); } else if (p.heard.length) p.on.hear(p.heard.splice(0)); }
      await rest();
    }
    for (const p of last) if (!w.pages.includes(p)) faults.push(`${p.name} couldn't open at the end: ${p.failed?.stack}`);
    const files = server.files(), state = K.parse(files), have = wordsIn(files);
    for (const p of w.pages) {
      if (p.on.busy()) faults.push(`${p.name} is stuck`);
      const d = K.alike(p.on.shown(), state);
      if (d) faults.push(`${p.name} shows something else than the server has: ${d}`);
    }
    amended();
    for (const e of batches.values()) {
      if (alone && e.status === "refused" && !e.told && !ownGone(e) && !sentAgain(e)) faults.push(`${e.id} (${e.label}) was refused, with nobody else there`);
      else if (e.status === "refused" && !e.told && !sentAgain(e) && !(e.private && e.page.closed)) faults.push(`${e.id} (${e.label}) was refused and nobody was told`);
      if (e.status === "sent") faults.push(`${e.id} (${e.label}) never got to the server, and nobody was told`);
    }
    faults.push(...(K.end?.(w, { state, have, typed, batches, twice }) || []));
    if (faults.length) throw new Error(faults.join("\n"));
  } catch (e) { throw new Error(`seed ${seed}${hosted ? " (hosted)" : ""}: ${e.message}\n${log.join("\n")}`, { cause: e }); } finally {
    for (const p of w.pages) try { p.on.stop(); } catch {}
    for (const f of w.flight) f.reject(new TypeError("closed"));
    await ticks();
    await server.stop();
  }
  return { batches: K.whole ? w.edits : batches.size };
}

// Many seeds of a kind; a line of what went wrong for each, the whole story of the first. FAULTS=file: all of them there.
export async function seeds(K, { count, hosted = false, steps, alone = false } = {}) {
  const bad = [], n = SEEDS || count, err = console.error;
  console.error = () => {};
  let edits = 0;
  try {
    for (let s = FROM; s < FROM + n; s++) {
      try { edits += (await randomRun(K, s, { hosted, steps, alone })).batches; } catch (e) { bad.push(e.message); if (process.env.FAULTS) fs.appendFileSync(process.env.FAULTS, `${e.message}\n\n`); }
    }
  } finally { console.error = err; }
  return { runs: n, edits, bad };
}
