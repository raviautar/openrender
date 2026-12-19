// OpenRender: what agents change, kept so that just that can be taken back. No dependencies.
//
//   <artifact>/.agent-history/index.json   {v: 1, changes: [change]}, oldest first
//   <artifact>/.agent-history/<c>.json     how to undo one: {steps: [{<path>: [was, now]}], undo?: [sheet ops]}
//   <artifact>/.agent-history/blobs/<h>    the files' bytes before and after, once each
//
// A change: {id, agent: {name, kind}, startedAt, at, writes, places, session?, undone?: {by, at, version, change},
//            undoes?: the change it took back (agent is who did), again?: the change it put back after an undo, by?: who
//            put it back, lost?: why it can't be undone any more, last: where its last write was}
//
// Every write of an agent is caught where it lands: the writers tell the store each file before they write it
// (store.noteWrite), so its bytes are read just before and just after, in one go with the write itself. Writes of one
// agent less than BURST_MS apart are one change with one card. What somebody else writes in between starts a new step
// inside it and is never part of it. A sheet's change is its undo ops (viewer/sheet-ops.js) instead of its bytes, and
// rows or columns anyone puts in or takes out later move them along.
//
// Undoing walks the steps backwards over what is there now (lib/undo-files.mjs, lib/undo-sheet.mjs). When a later edit
// sits on the same words or thing, nothing is written and the overlaps come back with 409; the same call with
// overlaps: "keep", "undo" or {<key>: either} then does it. The undo is a write like any other: a version of its own,
// an event, and a change itself, so it can be taken back too.
//
// A write that was never noted here (the server stopped in between, a file written straight on disk) counts as
// somebody else's: it stays, or it is asked about. Keeping this never fails a write.

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { StoreError } from "./store.mjs";
import { writeAtomic } from "./atomic.mjs";
import { makeAsk } from "./take-back.mjs";
import { stepBack, placesOf, tracked, INDEX_OF, fileName } from "./undo-files.mjs";
import { planUndo, shiftThrough, undoBetween, sheetPlaces } from "./undo-sheet.mjs";
import { SHEET_DIR, BOOK } from "./sheet-files.mjs";

export const BURST_MS = 60 * 1000;      // writes closer together than this are one change
export const WRITING_MS = 6 * 1000;     // how long after its last write an agent still counts as writing
const KEEP = 40;                        // changes kept per artifact
const KEEP_BYTES = 24 << 20;            // and the bytes they may hold; the newest always stays
const MAX_PLACES = 80;
const DIR = ".agent-history";

const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
const sha = (buf) => crypto.createHash("sha1").update(buf).digest("hex");
const sameBytes = (a, b) => (a == null || b == null ? a == null && b == null : Buffer.compare(a, b) === 0);
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const read = (f) => { try { return fs.readFileSync(f); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; } };

// "3 paragraphs changed, 1 added": by what they are and what happened, at most three.
export function summaryOf(places) {
  const counts = new Map();
  for (const p of places) { const k = `${p.noun}|${p.what}`; counts.set(k, (counts.get(k) || 0) + (p.count || 1)); }
  const list = [...counts].map(([k, n]) => { const [noun, what] = k.split("|"); return { noun, what, n }; });
  const some = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const out = [];
  let last = null;
  for (const c of list.sort((a, b) => b.n - a.n).slice(0, 3)) { out.push(c.noun === last ? `${c.n} ${c.what}` : `${some(c.n, c.noun)} ${c.what}`); last = c.noun; }
  return out.join(", ") + (list.length > 3 ? " and more" : "");
}

export function openAgentChanges({ store, docs, sheets, dash, ds, versions, emit = () => {}, now = () => Date.now() }) {
  const asking = new AsyncLocalStorage();      // the request under way: {session}
  let cap = null;                              // the write being caught: {id, type, files: Map(rel -> bytes before), ops}
  let held = null;                             // one caught whose author is told right after (versions.record)

  const dirOf = (id) => path.join(store.rootOf(id), DIR);
  const readIndex = (id) => { const j = readJson(path.join(dirOf(id), "index.json")); return { v: 1, changes: Array.isArray(j?.changes) ? j.changes : [], ...(j?.sheet ? { sheet: j.sheet } : {}) }; };
  const writeIndex = (id, ix) => writeAtomic(path.join(dirOf(id), "index.json"), JSON.stringify(ix, null, 1));
  const readSteps = (id, c) => readJson(path.join(dirOf(id), `${c}.json`), null);
  const blob = (id, h) => path.join(dirOf(id), "blobs", h);

  function keep(id, buf) {
    if (buf == null) return null;
    const h = sha(buf), f = blob(id, h);
    if (!fs.existsSync(f)) writeAtomic(f, buf);
    return h;
  }
  function bytes(id, h) {
    if (h == null) return null;
    const b = read(blob(id, h));
    if (b == null) throw new StoreError(410, "what was there before this change is no longer kept; version history still has it");
    return b;
  }

  // ---------- catching writes

  store.onNote = (id, rel) => {
    if (!cap || cap.id !== id || !rel || cap.files.has(rel) || !tracked(rel)) return;
    if (cap.type === "sheet" && (rel === BOOK || rel.startsWith(`${SHEET_DIR}/`))) return;
    cap.files.set(rel, read(path.join(store.rootOf(id), rel)));
  };
  // A sheet's batch: who wrote it, the ops that undo it, the rows and columns it moved.
  store.onSheet = (id, batch) => {
    if (cap?.id === id) cap.ops.push(batch);
    moved(id, batch);
  };

  // Runs a write and returns {out, got}; a write inside a write belongs to the outer one.
  function caught(id, fn) {
    const c = { id, type: store.get(id).type, files: new Map(), ops: [] };
    cap = c;
    try { return { out: fn(), got: c }; } finally { cap = null; }
  }
  const safely = (fn) => { try { return fn(); } catch (e) { console.error(e); return null; } };

  // Wraps writer[name] so an agent's calls are kept. author(args): who writes. only(out): the files that count.
  function watch(writer, name, author, { only = null, state = false } = {}) {
    const real = writer[name];
    if (typeof real !== "function") return;
    writer[name] = (id, ...args) => {
      const who = author(args);
      if (cap || who?.kind !== "agent") return real(id, ...args);
      let before = null;
      if (state) safely(() => { before = clone(modelOf(id)); });
      const { out, got } = caught(id, () => real(id, ...args));
      if (state && before) safely(() => got.ops.push({ undo: undoBetween(before, modelOf(id)), shifts: [] }));
      safely(() => note(got, who, { only: only?.(out) }));
      return out;
    };
  }
  const inOpts = (i) => (args) => args[i]?.author;
  const direct = (i) => (args) => args[i];
  watch(docs, "writeTab", inOpts(2));
  watch(docs, "edit", inOpts(2));
  watch(docs, "addTab", direct(1));
  watch(docs, "removeTab", direct(1));
  watch(docs, "restore", direct(1));
  watch(sheets, "ops", inOpts(1));
  watch(sheets, "importFile", inOpts(1));
  watch(sheets, "restore", direct(1), { state: true });
  for (const [k, at] of [["write", inOpts(1)], ["rowWrite", direct(1)], ["pencil", direct(1)], ["saveDraft", direct(1)], ["restore", direct(1)]]) watch(dash, k, at);
  const dsFiles = (out) => [...(out?.wrote || []), ...(out?.removed || [])].map((p) => `project/${p}`);
  watch(ds, "write", inOpts(1), { only: dsFiles });
  watch(ds, "upload", inOpts(2), { only: dsFiles });
  watch(ds, "restore", direct(1));
  watch(versions, "restore", direct(1));

  // Designs, whiteboards, decks and plain files: the store writes, then the version is told who did.
  for (const name of ["canvasOps", "boardOps", "deckOps", "setTweaks", "setTweakValues", "writeFile", "deleteFile"]) {
    const real = store[name];
    if (typeof real !== "function") continue;
    store[name] = (id, ...args) => {
      if (cap) return real(id, ...args);
      const { out, got } = caught(id, () => real(id, ...args));
      held = got;
      queueMicrotask(() => { if (held === got) held = null; });
      return out;
    };
  }
  const record = versions.record;
  versions.record = (id, author, ...args) => {
    const got = held?.id === id ? held : null;
    held = null;
    try { return record(id, author, ...args); } finally { if (got && author?.kind === "agent") safely(() => note(got, author)); }
  };

  // ---------- keeping a change

  // What was caught, as files that really differ: {rel: {was, now}}.
  function filesIn(got, only) {
    const files = {};
    for (const [rel, was] of got.files) {
      if (only && !only.includes(rel)) continue;
      if (got.type === "design-system" && /^project\/(tokens\.css|manifest\.json|api\/)/.test(rel)) continue;
      const cur = read(path.join(store.rootOf(got.id), rel));
      if (!sameBytes(was, cur)) files[rel] = { was, now: cur };
    }
    return files;
  }

  function note(got, author, { only = null, undoes = null, again = null } = {}) {
    const { id, type } = got;
    const files = filesIn(got, only);
    const ops = got.ops.filter((b) => b.undo?.length);
    if (!Object.keys(files).length && !ops.length) return null;
    const t = now(), iso = new Date(t).toISOString();
    const session = asking.getStore()?.session || null;
    const ix = readIndex(id);
    const agent = again ? again.agent : { name: author.name, kind: author.kind };
    let c = undoes || again ? null : ix.changes.findLast((x) => !x.undoes && x.agent.name === agent.name && (x.session || null) === session);
    if (c && (c.undone || c.lost || c.again || t - Date.parse(c.at) > BURST_MS || t < Date.parse(c.at) - BURST_MS)) c = null;
    let d = c ? readSteps(id, c.id) : null;
    if (!d) { c = null; d = { steps: [], undo: [] }; }
    if (!c) {
      c = { id: "c" + crypto.randomBytes(6).toString("hex"), agent, ...(session ? { session } : {}), startedAt: iso, at: iso, writes: 0, places: [], ...(undoes ? { undoes } : {}), ...(again ? { again: again.id, by: { name: author.name, kind: author.kind } } : {}) };
      ix.changes.push(c);
    }
    c.at = iso;
    c.writes++;
    const places = placesOf(type, files);
    for (const b of ops) { d.undo = [...b.undo, ...d.undo]; places.push(...sheetPlaces(modelOf(id), b.undo)); }
    if (Object.keys(files).length) {
      const step = Object.fromEntries(Object.entries(files).map(([rel, f]) => [rel, [keep(id, f.was), keep(id, f.now)]]));
      const last = d.steps.at(-1);
      // Nobody wrote in between: the two steps are one.
      if (last && Object.entries(step).every(([rel, [was]]) => !(rel in last) || last[rel][1] === was)) {
        for (const [rel, [was, cur]] of Object.entries(step)) last[rel] = [rel in last ? last[rel][0] : was, cur];
      } else d.steps.push(step);
    }
    c.places = joinPlaces(c.places, places).slice(0, MAX_PLACES);
    c.last = brief(places);
    writeAtomic(path.join(dirOf(id), `${c.id}.json`), JSON.stringify(d));
    if (type === "sheet") ix.sheet = sheetSumOf(id);
    prune(id, ix);
    writeIndex(id, ix);
    if (agent.kind === "agent" && !undoes) {
      emit({ type: "agent", id, state: again ? "again" : "wrote", agent, change: shown(c), places: c.last });
    }
    return c;
  }

  // The same place touched twice is one place: as it was first, as it is last. Added and gone again: no place at all.
  function joinPlaces(old, more) {
    const out = new Map(old.map((p) => [p.key, p]));
    for (const { before, after, ...p } of more) {
      const was = out.get(p.key);
      if (was?.what === "added" && p.what === "removed") { out.delete(p.key); continue; }
      out.delete(p.key);
      out.set(p.key, { ...p, what: was?.what === "added" ? "added" : was?.what === "removed" && p.what === "added" ? "changed" : p.what });
    }
    return [...out.values()];
  }
  const brief = (places) => places.slice(0, 40).map(({ before, after, ...p }) => p);
  const shown = ({ session, places, last, ...c }) => ({ ...c, summary: summaryOf(places || []), places: brief(places || []) });

  function prune(id, ix) {
    const size = (c) => { let n = 0; const d = readSteps(id, c.id); const seen = new Set(); for (const s of d?.steps || []) for (const pair of Object.values(s)) for (const h of pair) if (h && !seen.has(h)) { seen.add(h); try { n += fs.statSync(blob(id, h)).size; } catch {} } return n + JSON.stringify(d?.undo || []).length; };
    let total = 0, from = 0;
    if (ix.changes.length > KEEP) from = ix.changes.length - KEEP;
    for (let i = ix.changes.length - 1; i >= from; i--) { total += size(ix.changes[i]); if (total > KEEP_BYTES && i < ix.changes.length - 1) { from = i + 1; break; } }
    const gone = ix.changes.splice(0, from);
    for (const c of gone) { try { fs.unlinkSync(path.join(dirOf(id), `${c.id}.json`)); } catch {} }
    const used = new Set();
    for (const c of ix.changes) for (const s of readSteps(id, c.id)?.steps || []) for (const pair of Object.values(s)) for (const h of pair) if (h) used.add(h);
    let names = [];
    try { names = fs.readdirSync(path.join(dirOf(id), "blobs")); } catch {}
    for (const n of names) if (!used.has(n) && !n.startsWith(".")) { try { fs.unlinkSync(blob(id, n)); } catch {} }
  }

  // ---------- sheets: the undo ops follow the rows and columns

  const modelOf = (id) => { const { book, sheets: all } = sheets.read(id); return { book, sheets: all }; };
  // What the sheet's files hold, so a file written past the server is noticed: its cells may have moved.
  function sheetSumOf(id) {
    const root = store.rootOf(id), h = crypto.createHash("sha1");
    h.update(read(path.join(root, BOOK)) || "");
    let names = [];
    try { names = fs.readdirSync(path.join(root, SHEET_DIR)).filter((f) => f.endsWith(".json")).sort(); } catch {}
    for (const n of names) { h.update(n); h.update(read(path.join(root, SHEET_DIR, n)) || ""); }
    return h.digest("hex");
  }
  const pendingSheet = (ix) => ix.changes.filter((c) => !c.lost && (!c.undone || c.undoes));
  // After anyone's batch. batch.restored: the book was put back whole, so nobody knows where the cells went.
  function moved(id, batch) {
    safely(() => {
      const ix = readIndex(id);
      const open = pendingSheet(ix);
      if (!open.length) return;
      for (const c of open) {
        if (batch.restored) { c.lost = "the sheet went back to an earlier version since"; continue; }
        if (!batch.shifts?.length) continue;
        const d = readSteps(id, c.id);
        if (!d?.undo?.length) continue;
        for (const s of batch.shifts) d.undo = shiftThrough(modelOf(id), d.undo, s);
        writeAtomic(path.join(dirOf(id), `${c.id}.json`), JSON.stringify(d));
      }
      ix.sheet = sheetSumOf(id);
      writeIndex(id, ix);
    });
  }

  // ---------- reading

  function list(id) {
    store.get(id);
    const t = now();
    const all = readIndex(id).changes.slice().reverse();
    // Read from what is kept, so it goes by itself when an agent stops midway, and a page opened now sees it too.
    const w = all.filter((c) => !c.undoes && !c.again && !c.undone && Math.abs(t - Date.parse(c.at)) < WRITING_MS);
    return { now: new Date(t).toISOString(), writing: w.map((c) => ({ agent: c.agent, change: c.id, places: c.last || [], ago: t - Date.parse(c.at) })), changes: all.map(shown) };
  }

  function find(id, cid, who = null) {
    const ix = readIndex(id);
    const c = cid && cid !== "latest" ? ix.changes.find((x) => x.id === cid)
      : ix.changes.findLast((x) => !x.undoes && !x.undone && (who?.kind !== "agent" || x.agent.name === who.name));
    if (!c) throw new StoreError(404, cid && cid !== "latest" ? `no change ${cid} here; an agent's last ${KEEP} changes are kept` : who?.kind === "agent" ? `${who.name} has no change here that can be undone` : "no agent changed this yet");
    return { ix, c };
  }

  // Everything the change did, with what was there before and after, and what a later edit overlaps.
  function get(id, cid) {
    const { c } = find(id, cid);
    const type = store.get(id).type;
    const d = readSteps(id, c.id) || { steps: [], undo: [] };
    const parts = new Map();
    const add = (places) => { for (const p of places) { const was = parts.get(p.key); parts.set(p.key, was ? { ...p, what: was.what === "added" ? (p.what === "removed" ? null : "added") : p.what, before: was.before } : p); } };
    for (const s of d.steps) add(placesOf(type, Object.fromEntries(Object.entries(s).map(([rel, [a, b]]) => [rel, { was: bytes(id, a), now: bytes(id, b) }]))));
    if (d.undo?.length) add(sheetPlaces(modelOf(id), d.undo));
    let overlaps = [];
    if (!c.undone && !c.lost) safely(() => { overlaps = plan(id, c, null).ask.open.map(asked); });
    return { ...shown(c), parts: [...parts.values()].filter((p) => p.what), overlaps };
  }

  // ---------- undoing

  const says = (v) => (v == null ? null : typeof v === "string" ? v : Array.isArray(v) && v.length === 2 && typeof v[1] === "string" ? v[1] : JSON.stringify(v));
  const short = (v) => { const s = says(v); return s == null ? null : s.length > 2000 ? s.slice(0, 2000) + "…" : s; };
  const textIn = (v) => { const o = Array.isArray(v) ? v[0] : v; return o && typeof o === "object" ? short(o.text ?? o.title ?? o.name ?? v) : short(v); };
  const asked = (o) => ({ key: o.key, label: o.label || fileName(String(o.where)), where: o.where, ...(o.tab ? { tab: o.tab } : {}), ...(o.sheet ? { sheet: o.sheet } : {}), ...(o.ranges ? { ranges: o.ranges } : {}), before: textIn(o.was), agent: textIn(o.now), now: textIn(o.cur), ...(o.gone ? { removed: true } : {}), ...(o.around ? { around: o.around } : {}) });

  // The undo worked out on what is there now, nothing written: {files: Map(rel -> bytes | null), ops, ask, notes}.
  function plan(id, c, choices) {
    const type = store.get(id).type, root = store.rootOf(id);
    const d = readSteps(id, c.id);
    if (!d) throw new StoreError(410, "how to undo this change is no longer kept; version history still has what was there before");
    const ask = makeAsk(choices), notes = [];
    const disk = new Map(), first = new Map();
    const there = {
      get(rel) { if (!disk.has(rel)) { const b = read(path.join(root, rel)); disk.set(rel, b); first.set(rel, b); } return disk.get(rel); },
      set(rel, b) { there.get(rel); disk.set(rel, b); },
    };
    for (const s of d.steps.slice().reverse()) {
      const files = Object.fromEntries(Object.entries(s).map(([rel, [a, b]]) => [rel, { was: bytes(id, a), now: bytes(id, b) }]));
      try { stepBack(type, files, there, ask, notes); } catch (e) { if (e.status) throw new StoreError(e.status, e.message); throw e; }
    }
    const files = new Map([...disk].filter(([rel, b]) => !sameBytes(b, first.get(rel))));
    const ops = d.undo?.length ? planUndo(modelOf(id), d.undo, ask, notes) : [];
    return { files, ops, ask, notes: [...new Set(notes)] };
  }

  // {overlaps: "keep" | "undo" | {key: either}}. Run it with the artifact's lock held, like any write.
  function undo(id, cid, author, { overlaps = null, client } = {}) {
    const a = store.get(id);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    const { c } = find(id, cid, author);
    if (c.undone) throw new StoreError(409, `${c.undoes ? "That undo" : `${c.agent.name}'s change`} was undone already, by ${c.undone.by.name}`);
    if (c.lost) throw new StoreError(409, `This change can't be taken back on its own any more: ${c.lost}. Version history has what was there before`);
    if (a.type === "sheet" && readIndex(id).sheet !== sheetSumOf(id)) throw new StoreError(409, "This change can't be taken back on its own: the sheet's files were changed outside OpenRender since, so its cells may have moved. Version history has what was there before");
    const p = plan(id, c, overlaps);
    if (p.ask.open.length) {
      const n = p.ask.open.length;
      const e = new StoreError(409, `Nothing was undone: ${n === 1 ? "one part of this change was" : `${n} parts of this change were`} edited after it (${p.ask.open.slice(0, 3).map((o) => o.label || o.where).join("; ")}${n > 3 ? "; …" : ""}). Choose to keep the later edits, or to undo those parts too`);
      e.data = { overlaps: p.ask.open.map(asked), notes: p.notes };
      throw e;
    }
    const kept = p.ask.used.filter((o) => o.choice === "keep").map((o) => o.label || o.where);
    let version = null, made = null;
    // Taking an undo back puts the agent's change there again, as a change of that agent that can be undone as before.
    const first = c.undoes ? readIndex(id).changes.find((x) => x.id === c.undoes) || { id: c.undoes, agent: { name: "Agent", kind: "agent" } } : null;
    const mark = first ? { undoOf: c.id, putBack: first.agent.name } : { undoOf: c.id, undid: c.agent.name };
    if (p.files.size || p.ops.length) {
      store.versionMark = mark;
      let got;
      try { const r = caught(id, () => put(id, a, p, author, client)); got = r.got; version = r.out; } finally { store.versionMark = null; }
      made = safely(() => note(got, author, first ? { again: first } : { undoes: c.id }));
    }
    const after = readIndex(id);
    const mine = after.changes.find((x) => x.id === c.id);
    const iso = new Date(now()).toISOString();
    if (mine) mine.undone = { by: { name: author.name, kind: author.kind }, at: iso, version, ...(made ? { change: made.id } : {}) };
    safely(() => writeIndex(id, after));
    if (!first) emit({ type: "agent", id, state: "undone", agent: c.agent, change: { ...shown(mine || c) }, by: { name: author.name, kind: author.kind }, ...(client ? { client } : {}) });
    return { undone: c.id, agent: c.agent, version, change: made?.id || null, ...(first ? { putBack: first.agent.name } : {}), ...(made ? {} : { unchanged: true }), kept, notes: p.notes };
  }

  // The result written the way each type writes, so versions, events and everything that follows from a write happen.
  function put(id, a, p, author, client) {
    if (p.ops.length) return sheets.ops(id, p.ops, { author, client }).version;
    const files = [...p.files];
    if (a.type === "data") {
      const writes = files.map(([rel, b]) => {
        const doc = rel.replace(/^project\//, "").replace(/^rows\//, "data/").replace(/^data\/data\//, "data/");
        const file = doc.startsWith("files/");
        const name = file ? doc : doc.replace(/\.json$/, "");
        return b == null ? { op: "delete", path: name } : { op: "set", path: name, data: file ? { text: b.toString("utf8") } : JSON.parse(b.toString("utf8")) };
      });
      return dash.write(id, writes, { author, client }).version;
    }
    if (a.type === "design-system") return ds.write(id, Object.fromEntries(files.map(([rel, b]) => [rel.replace(/^project\//, ""), b == null ? null : { base64: b.toString("base64") }])), { author, client, note: "Undid an agent's change" }).version;
    const index = INDEX_OF[a.type];
    store.putFiles(id, files.sort(([x, bx], [y, by]) => (x === index) - (y === index) || (bx == null) - (by == null)));
    let version = null;
    if (a.type === "doc") version = docs.wrote(id, files.map(([rel]) => rel), author, { client });
    else {
      version = record(id, author);
      emit({ type: "changed", id, path: index || files[0][0], files: files.map(([rel]) => rel).filter((r) => r !== index), version, undone: true, ...store.seqOf?.(id), ...(client ? { client } : {}) });
    }
    return version;
  }

  // ---------- the request a write came with: its agent's session, so two agents of one name are two

  const during = (session, fn) => asking.run({ session: typeof session === "string" && /^[\w-]{4,64}$/.test(session) ? session : null }, fn);

  return { list, get, undo, during };
}
