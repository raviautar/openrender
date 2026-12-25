// OpenRender: what agents change, kept so that just that can be taken back. No dependencies.
//
//   <artifact>/.agent-history/index.json   {v: 1, changes: [change], asides?}, oldest first
//   <artifact>/.agent-history/<c>.json     how to undo one: {steps: [{<path>: [was, now]}], undo?: [sheet ops],
//                                          log?: [{what, at, step, undo, call?}]}; log: its last writes one by one, so an
//                                          agent can take back its last write alone (step: it is the next of steps from the
//                                          end; undo: how many sheet ops, newest write first; call: the tool call it was
//                                          part of: all of one call's are one write to whoever counts them)
//   <artifact>/.agent-history/blobs/<h>    the files' bytes before and after, once each
//
// A change: {id, agent: {name, kind}, startedAt, at, writes: how many calls, call?: the last of them, places, session?, first?: the agent's
//            first writing of a render it made in this session (the page gives it no card and no Undo), undone?: {by, at, version, change},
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
// An agent that names no change takes back its last write alone, and is told which of its earlier ones still stand
// (still): a minute can hold two things it was asked for, and too little undone is put right in one call. A change that is
// named, as the page's card does, goes whole.
//
// What an agent writes that can't be taken back here (a dashboard's draft, a suggestion) is named with aside(): its
// "undo my latest" then says so, instead of undoing the older change before it.
//
// A write that was never noted here (the server stopped in between, a file written straight on disk) counts as
// somebody else's: it stays, or it is asked about. Keeping this never fails a write.

import { earlier as sharedEarlier } from "./agent-sessions.mjs";
import fs, { plainName } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { StoreError, safeRel } from "./store.mjs";
import { writeAtomic } from "./atomic.mjs";
import { partsIn } from "./parts.mjs";
import { wordsIn } from "./unseen-cells.mjs";
import { parseRange, addr } from "../viewer/sheet-formula.js";
import { makeAsk } from "./take-back.mjs";
import { stepBack, splitOff, placesOf, tracked, INDEX_OF, fileName, movedAlong } from "./undo-files.mjs";
import { planUndo, partsMovedBy, homelessIn, sortedIn, sortedBy, undoBetween, sheetPlaces } from "./undo-sheet.mjs";
import { SHEET_DIR, BOOK, modelKey } from "./sheet-files.mjs";
import { docPath, viewerKey } from "./dash.mjs";
import { checkPath, GENERATED } from "../viewer/ds-compile.js";
import { linesOut } from "../viewer/doc-edits.js";

export const BURST_MS = 60 * 1000;      // writes closer together than this are one change
export const WRITING_MS = 6 * 1000;     // how long after its last write an agent still counts as writing
const KEEP = 40;                        // changes kept per artifact, each with its undo
const KEEP_BYTES = 24 << 20;            // and the bytes they may hold; the newest always stays
const CHANGE_BYTES = 12 << 20;          // a change that holds more takes no more writes: the next one starts another
const MAX_PLACES = 80;                  // named on the list; a change of more says how many in `all`, in words
const LAST_WRITES = 12;                 // a change's last writes kept apart, the ones before them as one
const DIR = ".agent-history";

const sha = (buf) => crypto.createHash("sha1").update(buf).digest("hex");
const sameBytes = (a, b) => (a == null || b == null ? a == null && b == null : Buffer.compare(a, b) === 0);
const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
const read = (f) => { try { return fs.readFileSync(f); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return null; throw e; } };
// Null when there is no such file or it isn't JSON. One that can't be read right now throws: it is never taken for an
// empty one and written over.
const readJson = (f) => { const b = read(f); if (b == null) return null; try { return JSON.parse(b.toString("utf8")); } catch { return null; } };
const isChange = (c) => plainName(c?.id) && typeof c.agent?.name === "string" && typeof c.at === "string";
// {rel: [hash before, hash after]}: files inside the render, each by the name of a blob or null for none.
const isStep = (s) => !!s && typeof s === "object" && Object.entries(s).every(([rel, two]) => safeRel(rel) && Array.isArray(two) && two.every((h) => h == null || plainName(h)));
const cellsOf = (range) => { const g = parseRange(range), out = []; if (g) for (let r = g.r1; r <= g.r2; r++) for (let c = g.c1; c <= g.c2; c++) out.push(addr(r, c)); return out; };
const isSheetFile = (rel) => rel === BOOK || rel.startsWith(`${SHEET_DIR}/`);

// "3 paragraphs changed, 1 added": by what they are and what happened, at most three.
export function summaryOf(places) {
  const counts = new Map();
  for (const p of places) { const k = `${p.noun}|${p.what}`; counts.set(k, (counts.get(k) || 0) + (p.count || 1)); }
  const list = [...counts].map(([k, n]) => { const [noun, what] = k.split("|"); return { noun, what, n }; });
  // (A change on a sheet's tab keeps the noun an agent's tools have for it, "sheet"; a person reads "tab".)
  const said = (noun) => (noun === "sheet" ? "tab" : noun);
  const some = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const out = [];
  let last = null;
  for (const c of list.sort((a, b) => b.n - a.n).slice(0, 3)) { out.push(c.noun === last ? `${c.n} ${c.what}` : `${some(c.n, said(c.noun))} ${c.what}`); last = c.noun; }
  return out.join(", ") + (list.length > 3 ? " and more" : "");
}

// A change's places as its line on the list keeps them: the first ones, and the count of them all when there are more.
function keepPlaces(c, places) {
  c.places = places.slice(0, MAX_PLACES);
  if (places.length > MAX_PLACES) c.all = summaryOf(places); else delete c.all;
}
const ago = (at) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)); return m < 1 ? "a moment ago" : m < 120 ? `${m} minute${m === 1 ? "" : "s"} ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
const said = (c) => c.all || summaryOf(c.places || []);

// What a change's kept writes were, one per call, oldest first: [{what, at, entries}]
function callsIn(log = []) {
  const out = [];
  for (const w of log) {
    const last = out.at(-1);
    if (last && w.call && last.call === w.call) { last.entries.push(w); last.at = w.at; if (w.what && !last.what.includes(w.what)) last.what = [last.what, w.what].filter(Boolean).join(", "); } else out.push({ call: w.call, what: w.what, at: w.at, entries: [w] });
  }
  return out;
}

export function openAgentChanges({ store, docs, sheets, dash, ds, code = {}, motion = {}, versions, emit = () => {}, now = () => Date.now(), sessions = null }) {
  const earlier = sessions?.earlier || sharedEarlier;     // this app's sessions (lib/agent-sessions.mjs)
  const asking = new AsyncLocalStorage();      // the request under way: {session}
  let cap = null;                              // the write being caught: {id, type, files: Map(rel -> bytes before), ops}
  let held = null;                             // one caught whose author is told right after (versions.record)
  let sheetWas = null;                         // the sheet being written: {id, sum}, what its files held just before
  let undoing = null;                          // the undo being written: {id, change, by}

  const dirOf = (id) => path.join(store.rootOf(id), DIR);
  // The page's index file as it is now (a deck's deck.json): a slide written on its own is named by its number.
  const indexNow = (id, type) => (INDEX_OF[type] ? read(path.join(store.rootOf(id), INDEX_OF[type]))?.toString("utf8") ?? null : null);
  const readIndex = (id) => { const j = readJson(path.join(dirOf(id), "index.json")); return { v: 1, changes: Array.isArray(j?.changes) ? j.changes.filter(isChange) : [], ...(j?.sheet ? { sheet: j.sheet } : {}), ...(Array.isArray(j?.asides) ? { asides: j.asides } : {}) }; };
  const writeIndex = (id, ix) => writeAtomic(path.join(dirOf(id), "index.json"), JSON.stringify(ix, null, 1));
  const stepsFile = (id, c) => path.join(dirOf(id), `${c}.json`);
  const readWrites = (id, c) => { const d = readJson(stepsFile(id, c)); return Array.isArray(d?.steps) && d.steps.every(isStep) ? d : null; };
  // The same with the writes nobody wrote in between as one step: what the change did as a whole.
  const readSteps = (id, c) => { const d = readWrites(id, c); return d && { ...d, steps: joined(d.steps) }; };
  function joined(steps) {
    const out = [];
    for (const step of steps) {
      const last = out.at(-1);
      if (last && Object.entries(step).every(([rel, [was]]) => !(rel in last) || last[rel][1] === was)) {
        for (const [rel, [was, cur]] of Object.entries(step)) last[rel] = [rel in last ? last[rel][0] : was, cur];
      } else out.push({ ...step });
    }
    return out;
  }
  const blob = (id, h) => path.join(dirOf(id), "blobs", h);

  function keep(id, buf) {
    if (buf == null) return null;
    const h = sha(buf), f = blob(id, h);
    let size = -1;
    try { size = fs.statSync(f).size; } catch {}
    if (size !== buf.length) writeAtomic(f, buf);
    return h;
  }
  function bytes(id, h) {
    if (h == null) return null;
    const b = read(blob(id, h));
    if (b == null || sha(b) !== h) throw new StoreError(410, "what was there before this change is no longer kept; version history still has it");
    return b;
  }

  // ---------- catching writes

  store.onNote = (id, rel) => {
    if (!rel) return;
    if (isSheetFile(rel) && sheetWas?.id !== id) {
      sheetWas = { id, sum: safely(() => (pendingSheet(readIndex(id)).length ? sheetSumOf(id) : null)) };
      queueMicrotask(() => { sheetWas = null; });
    }
    if (!cap || cap.id !== id || cap.files.has(rel) || !tracked(rel)) return;
    if (cap.type === "sheet" && isSheetFile(rel)) return;
    // undefined: what was there can't be read, so this file is not part of the change.
    cap.files.set(rel, undefined);
    safely(() => cap.files.set(rel, read(path.join(store.rootOf(id), rel))));
  };
  // A sheet's batch: who wrote it, the ops that undo it, the rows and columns it moved.
  store.onSheet = (id, batch) => {
    if (cap?.id === id) cap.ops.push(batch);
    moved(id, batch);
    sheetWas = null;
  };

  // Runs a write and returns {out, got}; a write inside a write belongs to the outer one.
  function caught(id, fn, who = null) {
    const c = { id, type: store.get(id).type, files: new Map(), ops: [], who, at: now() };
    cap = c;
    try { return { out: fn(), got: c }; } finally { cap = null; }
  }
  const safely = (fn) => { try { return fn(); } catch (e) { console.error(e); return null; } };
  // Runs a write that makes a whole artifact (an import, a deck turned into a doc): it is new, nothing in it was changed,
  // so there is nothing to take back one part at a time. fn answers at once, not with a promise.
  let making = false;
  function asNew(fn) { store.making = making = true; try { return fn(); } finally { store.making = making = false; held = null; } }

  // Wraps writer[name] so an agent's calls are kept. author(args): who writes. only(out): the files that count.
  function watch(writer, name, author, { only = null, state = false } = {}) {
    const real = writer[name];
    if (typeof real !== "function") return;
    writer[name] = (id, ...args) => {
      const who = author(args);
      if (cap || making || who?.kind !== "agent") return real(id, ...args);
      let before = null;
      if (state) safely(() => { before = clone(modelOf(id)); });
      const { out, got } = caught(id, () => real(id, ...args), who);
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
  watch(docs, "renameTab", direct(2));
  watch(docs, "setFonts", direct(1));
  watch(docs, "setWide", direct(1));
  watch(docs, "restore", direct(1));
  watch(docs, "acceptSuggestion", direct(1));
  watch(sheets, "ops", inOpts(1));
  watch(sheets, "importFile", inOpts(1));
  watch(sheets, "restore", direct(1), { state: true });
  for (const [k, at] of [["write", inOpts(1)], ["rowWrite", direct(1)], ["pencil", direct(1)], ["saveDraft", direct(1)], ["restore", direct(1)]]) watch(dash, k, at);
  const dsFiles = (out) => [...(out?.wrote || []), ...(out?.removed || [])].map((p) => `project/${p}`);
  watch(ds, "write", inOpts(1), { only: dsFiles });
  watch(ds, "upload", inOpts(2), { only: dsFiles });
  watch(ds, "restore", direct(1));
  watch(code, "write", inOpts(1));
  watch(code, "edit", inOpts(1));
  watch(motion, "ops", inOpts(1));
  watch(motion, "write", inOpts(1));
  watch(versions, "restore", direct(1));

  // Designs, whiteboards, decks and plain files: the store writes, then the version is told who did.
  for (const name of ["canvasOps", "boardOps", "deckOps", "setTweaks", "setTweakValues", "writeFile", "deleteFile"]) {
    const real = store[name];
    if (typeof real !== "function") continue;
    store[name] = (id, ...args) => {
      if (cap || making) return real(id, ...args);
      // A sheet's own file written whole: known by how the book was and became, like a restore.
      const book = name === "writeFile" && isSheetFile(String(args[0])) && store.get(id).type === "sheet";
      const before = book ? safely(() => clone(modelOf(id))) : null;
      const { out, got } = caught(id, () => real(id, ...args));
      if (book) { moved(id, { restored: true, why: "the sheet's files were written over since" }); if (before) safely(() => got.ops.push({ undo: undoBetween(before, modelOf(id)), shifts: [] })); }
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
      if (was === undefined || (only && !only.includes(rel))) continue;
      if (got.type === "design-system" && /^project\/(tokens\.css|manifest\.json|api\/)/.test(rel)) continue;
      const cur = read(path.join(store.rootOf(got.id), rel));
      if (!sameBytes(was, cur)) files[rel] = { was, now: cur };
    }
    return files;
  }

  // Whether the render was made in this agent session (lib/store.mjs keeps a short name of it).
  const madeIn = (id, session) => { if (!session) return false; try { return store.get(id).session === "s" + crypto.createHash("sha256").update(session).digest("hex").slice(0, 12); } catch { return false; } };

  // The change a write of this agent goes on with, or null when it starts one.
  function goesOn(id, ix, name, t) {
    const session = asking.getStore()?.session || null;
    const c = ix.changes.findLast((x) => !x.undoes && x.agent.name === name && (x.session || null) === session);
    if (!c || c.undone || c.lost || c.again || t - Date.parse(c.at) > BURST_MS || t < Date.parse(c.at) - BURST_MS) return null;
    const d = readWrites(id, c.id);
    return d && sizeOf(id, c.id, d) <= CHANGE_BYTES ? c : null;
  }

  function note(got, author, { only = null, undoes = null, again = null } = {}) {
    const { id, type } = got;
    const files = filesIn(got, only);
    const ops = got.ops.filter((b) => b.undo?.length);
    if (!Object.keys(files).length && !ops.length) return null;
    const t = got.at, iso = new Date(t).toISOString();
    const session = asking.getStore()?.session || null, call = asking.getStore()?.call || null;
    const ix = readIndex(id);
    const agent = again ? again.agent : { name: author.name, kind: author.kind };
    let c = undoes || again ? null : goesOn(id, ix, agent.name, t);
    const d = c ? readWrites(id, c.id) : { steps: [], undo: [], log: [] };
    const fresh = !c;
    if (fresh) {
      // first: the agent's first writing of a render it made itself in this session, as when it fills a new doc. The
      // person never saw it any other way, so it is no change to them: no card, and no Undo that would empty the render.
      const first = !undoes && !again && agent.kind === "agent" && !ix.changes.length && madeIn(id, session);
      c = { id: "c" + crypto.randomBytes(6).toString("hex"), agent, ...(session ? { session } : {}), startedAt: iso, at: iso, writes: 0, places: [], ...(first ? { first: true } : {}), ...(undoes ? { undoes } : {}), ...(again ? { again: again.id, by: { name: author.name, kind: author.kind } } : {}) };
      ix.changes.push(c);
    }
    c.at = iso;
    if (!call || c.call !== call) c.writes++;
    if (call) c.call = call; else delete c.call;
    const places = placesOf(type, files, indexNow(id, type));
    for (const b of ops) { d.undo = [...b.undo, ...(d.undo || [])]; places.push(...sheetPlaces(modelOf(id), b.undo)); }
    if (Object.keys(files).length) {
      const step = Object.fromEntries(Object.entries(files).map(([rel, f]) => [rel, [keep(id, f.was), keep(id, f.now)]]));
      d.steps.push(step);
    }
    if (d.log) {
      d.log = [...d.log, { what: summaryOf(joinPlaces([], places)), at: iso, step: !!Object.keys(files).length, undo: ops.reduce((n, b) => n + b.undo.length, 0), ...(call ? { call } : {}) }];
      d.log = callsIn(d.log).slice(-LAST_WRITES).flatMap((w) => w.entries);
      const apart = d.log.filter((w) => w.step).length;
      d.steps = [...joined(d.steps.slice(0, d.steps.length - apart)), ...d.steps.slice(d.steps.length - apart)];
    } else d.steps = joined(d.steps);      // one begun by an older server
    keepPlaces(c, c.all || (d.steps.length && !d.undo?.length && c.writes > 1) ? placesIn(id, d) : joinPlaces(c.places, places));
    c.last = brief(places);
    if (places.length > c.last.length) c.lastAll = summaryOf(places); else delete c.lastAll;
    writeAtomic(stepsFile(id, c.id), JSON.stringify(d));
    // With others still open moved() keeps this, so a file changed outside in between is never taken for known.
    if (type === "sheet" && fresh && !pendingSheet(ix).some((x) => x !== c)) ix.sheet = sheetSumOf(id);
    const gone = old(id, ix);
    writeIndex(id, ix);
    safely(() => sweep(id, ix, gone));
    if (agent.kind === "agent" && !undoes) {
      emit({ type: "agent", id, state: again ? "again" : "wrote", agent, change: shown(c), places: c.last });
    }
    return c;
  }

  // What this session's own changes left, {a part's key (lib/parts.mjs): its value}: a server that keeps nothing in memory
  // between two calls (the hosted site's) knows from it which words are the agent's own (lib/unseen.mjs). A sheet's cells
  // by the sheet's own list of who wrote them last. An undo puts back what others wrote, so neither it nor what it undid
  // counts.
  function wrote(id) {
    const me = session(), out = new Map();
    if (!me) return out;
    const type = store.get(id).type;
    if (type === "sheet") {
      const by = `agent-${me}`.slice(0, 64), seen = new Set(), { sheets: all } = modelOf(id);
      for (const w of [...(sheets.log(id).writes || [])].reverse()) {
        if (!w.cells) break;
        for (const [sid, ranges] of Object.entries(w.cells)) for (const a of ranges.flatMap(cellsOf)) {
          const k = `cell ${sid}!${a}`;
          if (!seen.has(k)) { seen.add(k); if (w.who?.client === by) out.set(k, wordsIn(all[sid]?.cells[a])); }
        }
      }
      return out;
    }
    for (const c of readIndex(id).changes) {
      const d = c.session === me && !c.lost && !c.undone && !c.undoes ? readSteps(id, c.id) : null;
      for (const step of d?.steps || []) for (const [rel, f] of Object.entries(filesOf(id, step))) {
        const was = partsIn(type, rel, f.was), is = partsIn(type, rel, f.now);
        for (const [k, p] of is) if (was.get(k)?.v !== p.v) out.set(k, p.v);
        for (const k of was.keys()) if (!is.has(k)) out.delete(k);
        // a doc's words line by line: its section is written over whole, with what somebody else put between (docs.mjs edit)
        if (type === "doc" && rel.endsWith(".md")) { for (const l of linesOut(f.was, f.now)) out.delete(`line ${l}`); for (const l of linesOut(f.now, f.was)) out.set(`line ${l}`, l); }
      }
    }
    return out;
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
  // What steps come to as a whole: what was put back on the way isn't in it.
  const filesOf = (id, step) => Object.fromEntries(Object.entries(step).filter(([, [was, cur]]) => was !== cur).map(([rel, [was, cur]]) => [rel, { was: bytes(id, was), now: bytes(id, cur) }]));
  function placesIn(id, { steps, undo }) {
    let out = [];
    for (const s of joined(steps)) out = joinPlaces(out, placesOf(store.get(id).type, filesOf(id, s), indexNow(id, store.get(id).type)));
    if (undo?.length) out = joinPlaces(out, sheetPlaces(modelOf(id), undo));
    return out;
  }
  const brief = (places) => places.slice(0, 40).map(({ before, after, ...p }) => p);
  // A deck's slides by the number they have now: a slide put in before one an agent changed moves it on.
  function numbered(id, places) {
    if (!places?.some((p) => p.noun === "slide" && p.file)) return places;
    let slides = null;
    try { slides = JSON.parse(indexNow(id, "slides") || "null")?.slides; } catch {}
    if (!Array.isArray(slides)) return places;
    return places.map((p) => { const i = p.noun === "slide" && p.file && /^Slide \d+$/.test(p.label || "") ? slides.findIndex((x) => x?.file === p.file) : -1; return i >= 0 ? { ...p, label: `Slide ${i + 1}` } : p; });
  }
  const renum = (id, c) => (store.get(id).type === "slides" ? { ...c, places: numbered(id, c.places || []), ...(c.last ? { last: numbered(id, c.last) } : {}) } : c);
  const shown = ({ session, call, places, last, all, lastAll, ...c }) => ({ ...c, summary: said({ places, all }), ...(c.writes > 1 && last?.length ? { lastWrite: lastAll || summaryOf(last) } : {}), places: brief(places || []) });

  // The bytes a change holds; seen: the blobs counted already.
  function sizeOf(id, cid, d, seen = new Set()) {
    let n = 0;
    try { n = fs.statSync(stepsFile(id, cid)).size; } catch {}
    for (const s of d?.steps || []) for (const h of Object.values(s).flat()) if (h && !seen.has(h)) { seen.add(h); try { n += fs.statSync(blob(id, h)).size; } catch {} }
    return n;
  }
  // Takes the changes past the limits off the list and gives them.
  function old(id, ix) {
    const seen = new Set();
    let total = 0, n = 0, from = ix.changes.length;
    while (from && (n += ix.changes[from - 1].undoes ? 0 : 1) <= KEEP) from--;
    for (let i = ix.changes.length - 1; i >= from; i--) { total += sizeOf(id, ix.changes[i].id, readWrites(id, ix.changes[i].id), seen); if (total > KEEP_BYTES && i < ix.changes.length - 1) { from = i + 1; break; } }
    return ix.changes.splice(0, from);
  }
  // Their files, and the blobs no change on the list names, once the list without them is written.
  function sweep(id, ix, gone) {
    for (const c of gone) { try { fs.unlinkSync(stepsFile(id, c.id)); } catch {} }
    const steps = ix.changes.map((c) => readWrites(id, c.id));
    if (steps.some((d) => !d)) return;      // what one names can't be read: nobody knows which blobs are its
    const used = new Set(steps.flatMap((d) => (d.steps || []).flatMap((s) => Object.values(s).flat())));
    let names = [];
    try { names = fs.readdirSync(path.join(dirOf(id), "blobs")); } catch {}
    for (const n of names) if (!used.has(n) && !n.startsWith(".")) { try { fs.unlinkSync(blob(id, n)); } catch {} }
  }

  // ---------- sheets: the undo ops follow the rows and columns

  const modelOf = (id) => { const { book, sheets: all } = sheets.read(id); return { book, sheets: all }; };
  // What the sheet's files hold, so a file written past the server is noticed: its cells may have moved.
  const sums = new Map();      // id -> {key, sum}: worked out again only when a file's size or time is another one
  function sheetSumOf(id) {
    const root = store.rootOf(id), key = modelKey(root), h = crypto.createHash("sha1");
    if (sums.get(id)?.key === key) return sums.get(id).sum;
    h.update(read(path.join(root, BOOK)) || "");
    let names = [];
    try { names = fs.readdirSync(path.join(root, SHEET_DIR)).filter((f) => f.endsWith(".json")).sort(); } catch {}
    for (const n of names) { h.update(n); h.update(read(path.join(root, SHEET_DIR, n)) || ""); }
    const sum = h.digest("hex");
    sums.set(id, { key, sum });
    return sum;
  }
  const pendingSheet = (ix) => ix.changes.filter((c) => !c.lost && (!c.undone || c.undoes));
  const OUTSIDE = "the sheet's files were changed outside OpenRender since, so its cells may have moved";
  // After anyone's batch. batch.restored: the book was put back whole, so nobody knows where the cells went. Nor when
  // its files were not as the last write here left them. An undo is marked as done in the same go as its rows move, so
  // a server stopped right after it never puts them in or takes them out twice.
  function moved(id, batch) {
    safely(() => {
      const ix = readIndex(id);
      const open = pendingSheet(ix);
      if (!open.length) return;
      // A batch of the change itself: its list stays as it is, for the batch is undone before what came earlier.
      const mine = cap?.id === id && cap.who ? goesOn(id, ix, cap.who.name, cap.at) : null;
      const outside = ix.sheet !== sheetWas?.sum || sheetWas?.id !== id;
      for (const c of open) {
        if (undoing?.id === id && undoing.change === c.id) { c.undone = { by: undoing.by, at: new Date(now()).toISOString(), version: null }; continue; }
        if (batch.restored) { c.lost = batch.why || "the sheet went back to an earlier version since"; continue; }
        if (outside) { c.lost = OUTSIDE; continue; }
        if (c === mine || (!batch.shifts?.length && !batch.renames?.length && !batch.sorts?.length)) continue;
        const d = readWrites(id, c.id);
        if (!d?.undo?.length) continue;
        // Write by write, so each can still be taken back alone.
        const parts = [];
        let from = 0;
        for (const w of (d.log || []).slice().reverse()) { parts.unshift(d.undo.slice(from, from + w.undo)); from += w.undo; }
        parts.unshift(d.undo.slice(from));
        for (const move of [...(batch.renames || []), ...(batch.shifts || [])]) partsMovedBy(modelOf(id), parts, move);
        // a sort since: cells it wrote follow their rows; what can't follow is lost
        let sorted = false;
        for (const s of batch.sorts || []) {
          if (!parts.some((p) => sortedIn(p, s))) continue;
          const next = parts.map((p) => (sortedIn(p, s) ? sortedBy(p, s) : p));
          if (next.some((p) => p == null)) { sorted = true; break; }
          parts.splice(0, parts.length, ...next);
        }
        if (sorted) { c.lost = "cells it changed were sorted since"; continue; }
        (d.log || []).forEach((w, i) => { w.undo = parts[i + 1].length; });
        const undo = parts.slice().reverse().flat(), lost = homelessIn(d.undo, undo);
        if (lost.length) d.homeless = [...new Set([...(d.homeless || []), ...lost])];
        d.undo = undo;
        writeAtomic(stepsFile(id, c.id), JSON.stringify(d));
        // Its line on the list names the cells where they are now.
        keepPlaces(c, placesIn(id, d));
      }
      ix.sheet = sheetSumOf(id);
      writeIndex(id, ix);
    });
  }

  // ---------- reading

  function list(id) {
    store.get(id);
    const t = now(), session = asking.getStore()?.session || null;
    const all = (safely(() => readIndex(id)) || { changes: [] }).changes.slice().reverse();
    // Read from what is kept, so it goes by itself when an agent stops midway, and a page opened now sees it too.
    const w = all.filter((c) => !c.undoes && !c.again && !c.undone && Math.abs(t - Date.parse(c.at)) < WRITING_MS);
    const deck = store.get(id).type === "slides" ? (ps) => numbered(id, ps) : (ps) => ps;
    return { now: new Date(t).toISOString(), writing: w.map((c) => ({ agent: c.agent, change: c.id, places: deck(c.last || []), ago: t - Date.parse(c.at) })), changes: all.map((c) => { const x = shown(renum(id, c)); return { ...x, ...(session && c.session ? { mine: c.session === session || earlier(c.session, session) } : {}) }; }) };
  }

  function find(id, cid, who = null) {
    const ix = readIndex(id);
    // "latest", asked by an agent, is its own: of its name, and of its session when the request names one.
    const session = asking.getStore()?.session || null;
    const own = (x) => who?.kind !== "agent" || (x.agent.name === who.name && (!session || x.session === session));
    const c = cid && cid !== "latest" ? ix.changes.find((x) => x.id === cid) : ix.changes.findLast((x) => !x.undoes && !x.undone && own(x))
      // One of its name from a client that named no session, when it has none of its own.
      ?? (session && who?.kind === "agent" ? ix.changes.findLast((x) => !x.undoes && !x.undone && x.agent.name === who.name && !x.session) : undefined);
    // A chat taken up again is a new connection: "undo that" gets the change it most likely means, by its id.
    const before = !c && session && who?.kind === "agent" ? ix.changes.findLast((x) => !x.undoes && !x.undone && x.agent.name === who.name) : null;
    if (!c) throw new StoreError(404, cid && cid !== "latest" ? `no change ${cid} here; an agent's last ${KEEP} changes are kept` : who?.kind === "agent" ? (before ? `${who.name} has made no change here since it connected. ${earlier(before.session, session) ? "Its last from before" : "The last by that name, from another chat"}: ${said(renum(id, before))}, ${ago(before.at)}; undo_change with change: "${before.id}"${earlier(before.session, session) ? "" : " and asked: true"} takes it back if the user means that one, and list_changes shows the others` : `${who.name} has no change here that can be undone`) : "no change by an agent is kept here");
    return { ix, c };
  }

  // Everything the change did, with what was there before and after, and what a later edit overlaps.
  function get(id, cid) {
    const { c } = find(id, cid);
    const type = store.get(id).type;
    const d = readSteps(id, c.id) || { steps: [], undo: [] };
    const parts = new Map();
    const add = (places) => { for (const p of places) { const was = parts.get(p.key); parts.set(p.key, was ? { ...p, what: was.what === "added" ? (p.what === "removed" ? null : "added") : p.what, before: was.before, ...(p.shown ? { shown: { ...p.shown, before: was.shown ? was.shown.before : was.before } } : {}) } : p); } };
    for (const s of joined(d.steps)) add(placesOf(type, filesOf(id, s), indexNow(id, type)));
    if (d.undo?.length) add(sheetPlaces(modelOf(id), d.undo));
    let overlaps = [];
    if (!c.undone && !c.lost) safely(() => { overlaps = plan(id, c, null).ask.open.map(asked); });
    return { ...shown(renum(id, c)), ...(d.log ? { lastWrites: callsIn(d.log).map((w) => w.what).reverse() } : {}), parts: renum(id, { places: [...parts.values()].filter((p) => p.what) }).places, overlaps };
  }

  // What agents put there and is still theirs to move ("b:<board>", "n:<note>", "i:<item>"): added by a change still kept
  // and not taken back. A change of more places than it names is read from its steps.
  function added(id) {
    const out = new Set();
    for (const c of safely(() => readIndex(id))?.changes || []) {
      if (c.undone || c.undoes) continue;
      const ps = c.all ? safely(() => placesIn(id, readSteps(id, c.id) || { steps: [] })) || c.places : c.places;
      for (const p of ps || []) if (p.what === "added") out.add(p.key);
    }
    return out;
  }

  // ---------- undoing

  const says = (v) => (v == null ? null : typeof v === "string" ? v : Array.isArray(v) && v.length === 2 && typeof v[1] === "string" ? v[1] : JSON.stringify(v));
  const short = (v) => { const s = says(v); return s == null ? null : s.length > 2000 ? s.slice(0, 2000) + "…" : s; };
  const textIn = (v) => { const o = Array.isArray(v) ? v[0] : v; return o && typeof o === "object" ? short(o.text ?? o.title ?? o.name ?? v) : short(v); };
  const asked = (o) => ({ key: o.key, label: o.label || fileName(String(o.where)), where: o.where, ...(o.tab ? { tab: o.tab } : {}), ...(o.sheet ? { sheet: o.sheet } : {}), ...(o.ranges ? { ranges: o.ranges } : {}), before: textIn(o.was), agent: textIn(o.now), now: textIn(o.cur), ...(o.gone ? { removed: true } : {}), ...(o.around ? { around: o.around } : {}) });

  // The undo worked out on what is there now, nothing written: {files: Map(rel -> bytes | null), was: the same files as
  // they are now, ops, ask, notes}.
  function plan(id, c, choices) {
    const type = store.get(id).type, root = store.rootOf(id);
    const d = readSteps(id, c.id);
    if (!d) throw new StoreError(410, "how to undo this change is no longer kept; version history still has what was there before");
    const ask = makeAsk(choices), notes = [];
    const disk = new Map(), first = new Map();
    const there = {
      get(rel) { if (!safeRel(rel)) return null; if (!disk.has(rel)) { const b = read(path.join(root, rel)); disk.set(rel, b); first.set(rel, b); } return disk.get(rel); },
      set(rel, b) { if (!safeRel(rel)) return; there.get(rel); disk.set(rel, b); },
    };
    for (const s of d.steps.slice().reverse()) {
      const files = Object.fromEntries(Object.entries(s).map(([rel, [a, b]]) => [rel, { was: bytes(id, a), now: bytes(id, b) }]));
      try { stepBack(type, files, there, ask, notes); } catch (e) { if (e.status) throw new StoreError(e.status, e.message); throw e; }
    }
    const files = new Map([...disk].filter(([rel, b]) => !sameBytes(b, first.get(rel))));
    const ops = d.undo?.length ? planUndo(modelOf(id), d.undo, ask, notes, d.homeless) : [];
    return { files, was: first, ops, ask, notes: [...new Set(notes)] };
  }

  // Some places of a change as a change of their own, right after the rest of it. only: names as people and agents give
  // them (an artboard's file or title, a note's or an item's id, a slide's number or id, a file's path). -> its id
  const named = (p) => [p.key, p.board, p.board?.replace(/\.dc\.html$/, ""), p.note, p.item, p.slide, p.file, p.path, p.label, /^Slide \d+$/.test(p.label) ? p.label.slice(6) : null].filter((x) => x != null).map((x) => String(x).toLowerCase());
  function splitPlaces(id, cid, author, only) {
    const { ix, c } = find(id, cid, author);
    if (c.undone || c.lost) return c.id;
    const type = store.get(id).type, d = readWrites(id, c.id), list = placesIn(id, d || { steps: [] });
    const can = list.filter((p) => /^[bnisf]:/.test(p.key) || (type === "doc" && p.tab != null));
    if (d?.undo?.length || !can.length) throw new StoreError(409, type === "sheet" ? "One part of a sheet's change can't be undone on its own: writes takes back the last ones" : "One part of this change can't be undone on its own");
    const keys = new Set(only.map((o) => {
      const want = String(o).toLowerCase().replace(/^project\//, ""), hits = can.filter((p) => named(p).some((x) => x.replace(/^(f:)?project\//, "") === want)), [hit] = hits;
      if (new Set(hits.map((p) => p.key)).size > 1) throw new StoreError(409, `${JSON.stringify(o)} is the name of ${hits.length} places in that change, and nothing was undone; name the one you mean: ${hits.map((p) => `${JSON.stringify(p.key)} (${p.noun || ""} ${p.what || ""}: ${p.label || p.key})`).join(", ")}`);
      if (!hit) throw new StoreError(404, `${JSON.stringify(o)} isn't in that change; its places are ${can.slice(0, 20).map((p) => p.board || p.note || p.item || p.slide || p.path || p.label).join(", ")}`);
      return hit.key;
    }));
    // What moved along with one of them, as one move (its group, a section's items), goes back with it.
    for (const k of movedAlong(type, (d?.steps || []).map((s) => filesOf(id, s)), keys)) if (list.some((p) => p.key === k)) keys.add(k);
    if (list.every((p) => keys.has(p.key))) return c.id;
    const left = { ...d, steps: [] }, taken = { steps: [], undo: [], log: [] };
    const kept = (files) => Object.fromEntries(Object.entries(files).map(([rel, f]) => [rel, [keep(id, f.was), keep(id, f.now)]]));
    // A doc's paragraph is named as it reads at the end of the change: its writes are taken together (and can't be
    // told apart afterwards: the rest is then one write).
    const steps = type === "doc" ? joined(d.steps) : d.steps, together = steps.length !== d.steps.length;
    if (together) left.log = [];
    for (const s of steps) {
      const [a, b] = splitOff(type, filesOf(id, s), keys);
      left.steps.push(kept(a));
      if (together) left.log.push({ what: summaryOf(placesOf(type, a)), at: c.at, step: true, undo: 0 });
      if (Object.keys(b).length) { taken.steps.push(kept(b)); taken.log.push({ what: summaryOf(placesOf(type, b)), at: c.at, step: true, undo: 0 }); }
    }
    const own = { ...c, id: "c" + crypto.randomBytes(6).toString("hex"), writes: taken.steps.length };
    keepPlaces(own, placesIn(id, taken));
    writeAtomic(stepsFile(id, own.id), JSON.stringify(taken));
    keepPlaces(c, placesIn(id, left));
    if (together) c.writes = left.steps.length;
    ix.changes.splice(ix.changes.indexOf(c) + 1, 0, own);
    writeIndex(id, ix);
    writeAtomic(stepsFile(id, c.id), JSON.stringify(left));
    return own.id;
  }

  // The last n writes of a change as a change of their own, right after it: an agent writes fast, so what it did last may
  // be one change with what it did a moment before. -> its id
  function lastWrites(id, cid, author, n) {
    const { ix, c } = find(id, cid, author);
    if (n >= c.writes || c.undone || c.lost) return c.id;
    const d = readWrites(id, c.id), log = d?.log || [], all = callsIn(log);
    if (n > all.length) throw new StoreError(409, all.length ? `Only the last ${all.length} writes of this change can be told apart. Its id alone, change: "${c.id}", undoes all ${c.writes}` : `The writes of this change can't be told apart any more, and nothing was undone. Its id alone, change: "${c.id}", undoes all ${c.writes} of them: ${said(c)}`);
    const tail = all.slice(-n).flatMap((w) => w.entries), steps = tail.filter((w) => w.step).length, ops = tail.reduce((k, w) => k + w.undo, 0);
    const cut = d.steps.length - steps, undo = d.undo || [];
    const left = { ...d, steps: d.steps.slice(0, cut), undo: undo.slice(ops), log: log.slice(0, log.length - tail.length) }, taken = { ...d, steps: d.steps.slice(cut), undo: undo.slice(0, ops), log: tail };
    const own = { ...c, id: "c" + crypto.randomBytes(6).toString("hex"), startedAt: tail[0].at, writes: n };
    keepPlaces(own, placesIn(id, taken));
    writeAtomic(stepsFile(id, own.id), JSON.stringify(taken));
    Object.assign(c, { at: left.log.at(-1)?.at || c.startedAt, writes: c.writes - n });
    keepPlaces(c, placesIn(id, left));
    ix.changes.splice(ix.changes.indexOf(c) + 1, 0, own);
    writeIndex(id, ix);
    writeAtomic(stepsFile(id, c.id), JSON.stringify(left));
    return own.id;
  }

  // {overlaps: "keep" | "undo" | {key: either}, writes?: only the change's last so many writes}. Run it with the
  // artifact's lock held, like any write.
  function undo(id, cid, author, { overlaps = null, client, writes = null, only = null } = {}) {
    const a = store.get(id);
    if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    if (writes != null && !(Number.isInteger(writes) && writes > 0)) throw new StoreError(400, "writes is how many of the change's last writes to undo, from 1");
    if (only != null && !(Array.isArray(only) && only.length && only.length <= 100)) throw new StoreError(400, "only is a list of the places to undo");
    if (author.kind === "agent" && (!cid || cid === "latest")) notLast(id, author);
    // Its last write alone, when it names nothing.
    const last = author.kind === "agent" && (!cid || cid === "latest") && writes == null && only == null;
    if (last) writes = 1;
    let r;
    try { r = undoPart(id, a, cid, author, { overlaps, client, writes, only }); } catch (e) { if (last && e.data?.overlaps) e.data.writes = 1; throw e; }
    const still = author.kind === "agent" && !r.putBack ? safely(() => standing(id, author)) : null;
    return { ...r, ...(still ? { still } : {}) };
  }
  // What this agent did before it that is still there, newest first: {change, at, writes, what: [each write, as far as they
  // are kept apart]}
  function standing(id, author) {
    const session = asking.getStore()?.session || null;
    const c = readIndex(id).changes.findLast((x) => !x.undoes && !x.undone && !x.lost && x.places?.length && x.agent.name === author.name && (!session || x.session === session));
    if (!c) return null;
    const log = callsIn(readWrites(id, c.id)?.log).map((w) => w.what || "nothing that is left").reverse();
    return { change: c.id, at: c.at, writes: c.writes, summary: said(renum(id, c)), what: log };
  }
  function undoPart(id, a, cid, author, { overlaps, client, writes, only }) {
    if (writes == null && only == null) return undoOne(id, a, cid, author, { overlaps, client });
    // A part of a change is made a change of its own first. When it can't be undone it is put together again: asked once
    // more with the same words, it is the same part.
    const at = find(id, cid, author).c.id, index = readIndex(id), steps = read(stepsFile(id, at));
    cid = at;
    try {
      if (writes != null) cid = lastWrites(id, cid, author, writes);
      if (only != null) cid = splitPlaces(id, cid, author, only);
      return undoOne(id, a, cid, author, { overlaps, client });
    } catch (e) {
      if (e.status < 500 && cid !== at) {
        writeAtomic(stepsFile(id, at), steps);
        writeIndex(id, index);
        fs.rmSync(stepsFile(id, cid), { force: true });
      }
      if (e.data?.change) e.data.change = at;
      throw e;
    }
  }
  function undoOne(id, a, cid, author, { overlaps, client }) {
    const { c } = find(id, cid, author);
    if (c.undone) throw new StoreError(409, `${c.undoes ? "That undo" : `${c.agent.name}'s change`} was undone already, by ${c.undone.by.name}`);
    if (c.lost) throw new StoreError(409, `This change can't be undone on its own any more: ${c.lost}. Version history has what was there before.`);
    if (a.type === "sheet" && readIndex(id).sheet !== sheetSumOf(id)) throw new StoreError(409, `This change can't be undone on its own: ${OUTSIDE}. Version history has what was there before.`);
    const p = plan(id, c, overlaps);
    if (p.ask.open.length) {
      const n = p.ask.open.length;
      const e = new StoreError(409, `Nothing was undone: ${n === 1 ? "one part of this change was" : `${n} parts of this change were`} edited after it (${p.ask.open.slice(0, 3).map((o) => o.label || o.where).join("; ")}${n > 3 ? "; …" : ""}). Choose to keep the later edits, or to undo those parts too`);
      e.data = { change: c.id, overlaps: p.ask.open.map(asked), notes: p.notes };
      throw e;
    }
    const kept = p.ask.used.filter((o) => o.choice === "keep").map((o) => o.label || o.where);
    let version = null, made = null;
    // Taking an undo back puts the agent's change there again, as a change of that agent that can be undone as before.
    const first = c.undoes ? readIndex(id).changes.find((x) => x.id === c.undoes) || { id: c.undoes, agent: { name: "Agent", kind: "agent" } } : null;
    const mark = first ? { undoOf: c.id, putBack: first.agent.name } : { undoOf: c.id, undid: c.agent.name };
    if (p.files.size || p.ops.length) {
      ready(id, a.type, p);
      store.versionMark = mark;
      undoing = { id, change: c.id, by: { name: author.name, kind: author.kind } };
      let got;
      try { const r = caught(id, () => put(id, a, p, author, client, first ? first.agent : c.agent)); got = r.got; version = r.out; } catch (e) {
        // What could not be written may be only what goes with it (a version, generated files): then it is undone.
        const at = (to) => [...p.files].filter(([rel]) => sameBytes(read(path.join(store.rootOf(id), rel)), to.get(rel))).length;
        if (p.ops.length || at(p.files) < p.files.size) throw e.status ? e : refused(e, p.ops.length || at(p.was) === p.files.size ? "Nothing was undone" : "Only a part was undone, so undo it again");
        console.error(e);
        got = { id, type: a.type, files: p.was, ops: [] };
      } finally { store.versionMark = null; undoing = null; }
      made = safely(() => note(got, author, first ? { again: first } : { undoes: c.id }));
    }
    const after = readIndex(id);
    const mine = after.changes.find((x) => x.id === c.id);
    const iso = new Date(now()).toISOString();
    if (mine) mine.undone = { by: { name: author.name, kind: author.kind }, at: iso, version, ...(made ? { change: made.id } : {}) };
    safely(() => writeIndex(id, after));
    const isDeck = store.get(id).type === "slides";
    if (!first) emit({ type: "agent", id, state: "undone", agent: c.agent, change: { ...shown(renum(id, mine || c)) }, by: { name: author.name, kind: author.kind }, ...(client ? { client } : {}) });
    return { undone: c.id, what: said(renum(id, c)), places: isDeck ? numbered(id, brief(c.places || [])) : brief(c.places || []), writes: c.writes, agent: c.agent, version, change: made?.id || null, ...(first ? { putBack: first.agent.name } : {}), ...(p.files.size || p.ops.length ? {} : { unchanged: true }), kept, notes: p.notes };
  }

  const refused = (e, said) => Object.assign(new StoreError(500, `${said}: the disk refused it (${e.code || e.message})`), { cause: e });

  // Before an undo writes: what is there now and what will be is kept, so a disk that is full or can't be written to
  // refuses it with nothing changed; and what is there now is a version, also when it was written straight on disk.
  function ready(id, type, p) {
    try {
      writeIndex(id, readIndex(id));
      for (const [rel, b] of p.files) { keep(id, read(path.join(store.rootOf(id), rel))); keep(id, b); }
      const disk = { name: "Edited on disk", kind: "file" };
      if (type === "doc") {
        const v = docs.versions(id)[0], md = v ? docs.version(id, v.id).md : {};
        if (docs.info(id).tabs.some((t) => docs.readTab(id, t.id).markdown !== md[t.id])) docs.wrote(id, [], disk);
      } else if (INDEX_OF[type] || type === "code") record(id, disk);
    } catch (e) { throw refused(e, "Nothing was undone"); }
  }

  // The result written the way each type writes, so versions, events and everything that follows from a write happen.
  // Files the type's own writer doesn't take (a picture put there by its path) are written as they are. who: the agent
  // whose change it is.
  function put(id, a, p, author, client, who) {
    let version = null, rest = [...p.files];
    const more = client ? { client } : {};
    const own = (take, write) => {
      const taken = [];
      rest = rest.filter(([rel, b]) => { const w = take(rel, b); if (w) taken.push(w); return !w; });
      if (taken.length) version = write(taken).version ?? version;
    };
    if (p.ops.length) version = sheets.ops(id, p.ops, { author, client, over: true }).version;
    if (a.type === "data") {
      own((rel, b) => dashWrite(rel, b, who), (list) => {
        // A saved row under data/users/ is its viewer's own: the agent's goes back as the agent's.
        const theirs = list.filter((w) => w.path.startsWith("data/users/")), others = list.filter((w) => !theirs.includes(w));
        const r = others.length ? dash.write(id, others, { author: { ...author, undoing: true }, client }) : {};
        if (theirs.length) dash.write(id, theirs, { author: { ...who, undoing: true }, client });
        return r;
      });
    }
    if (a.type === "design-system") {
      own((rel, b) => { const to = rel.replace(/^project\//, ""); return to !== rel && !checkPath(to).reason && !GENERATED(to) && [to, b == null ? null : { base64: b.toString("base64") }]; },
        (list) => ds.write(id, Object.fromEntries(list), { author, client, note: "Undid an agent's change" }));
    }
    if (!rest.length) return version;
    // The index after the files it names, and before the ones it names no more.
    const index = INDEX_OF[a.type], rank = ([rel, b]) => (rel === index ? 1 : b == null ? 2 : 0);
    store.putFiles(id, rest.sort((x, y) => rank(x) - rank(y)));
    // The files are written: a version that can't be doesn't turn that into a failure.
    const rels = rest.map(([rel]) => rel);
    if (a.type === "doc") return safely(() => docs.wrote(id, rels, author, { client }));
    version = safely(() => record(id, author)) ?? version;
    emit({ type: "changed", id, path: index || rels[0], files: rels.filter((r) => r !== index), version, undone: true, ...store.seqOf?.(id), ...more });
    if (index && rels.includes("project/tweaks.json")) emit({ type: "changed", id, path: "project/tweaks.json", version, undone: true });      // an open page reads them by their own event
    return version;
  }
  // A dashboard's file as its own write, or null when it is none of its documents.
  function dashWrite(rel, b, who) {
    if (!/^project\/(dash|datasets|files|rows\/data)\//.test(rel)) return null;
    const doc = rel.replace(/^project\/(rows\/)?/, ""), file = doc.startsWith("files/"), name = file ? doc : doc.replace(/\.json$/, "");
    try {
      const p = docPath(name);
      if (p.kind === "row" && p.parts[1] === "users" && p.parts[2] !== viewerKey(who)) return null;
      if (b == null) return { op: "delete", path: name };
      return { op: "set", path: name, data: file ? { text: new TextDecoder("utf8", { fatal: true, ignoreBOM: true }).decode(b) } : JSON.parse(b.toString("utf8")) };
    } catch { return null; }
  }

  // ---------- the request a write came with: its agent's session, so two agents of one name are two

  // A write of an agent's that is no change here (a draft, a suggestion): undoing "the latest" would take back what was
  // before it, so it is said instead. what: as in "a suggestion"; how: the sentence that says how that is taken back.
  function aside(id, author, { what, how }) {
    if (author?.kind !== "agent") return;
    safely(() => {
      const ix = readIndex(id), session = asking.getStore()?.session || null, mine = (x) => x.name === author.name && (x.session || null) === session;
      ix.asides = [...(ix.asides || []).filter((x) => !mine(x)), { name: author.name, ...(session ? { session } : {}), at: new Date(now()).toISOString(), what: String(what).slice(0, 200), how: String(how).slice(0, 400) }].slice(-20);
      writeIndex(id, ix);
    });
  }
  function notLast(id, author) {
    const ix = readIndex(id), session = asking.getStore()?.session || null;
    const x = (ix.asides || []).findLast((y) => y.name === author.name && (!session || (y.session || null) === session));
    const own = (c) => !c.undoes && !c.undone && c.agent.name === author.name && (!session || c.session === session), c = ix.changes.findLast(own);
    if (!x || (c && Date.parse(c.at) > Date.parse(x.at))) return;
    throw new StoreError(409, `Nothing was undone: your last write was ${x.what}, which undo_change doesn't take back. ${x.how}${c ? ` To undo what you changed before it (${said(c) || "a change"}), name it: change: "${c.id}".` : ""}`);
  }

  // call: the tool call the request is part of.
  const during = (session, fn, call = null) => asking.run({ session: typeof session === "string" && /^[\w-]{4,64}$/.test(session) ? session : null, call }, fn);

  // The session of the request under way, or null: what an agent makes in one belongs together (store.session).
  const session = () => asking.getStore()?.session || null;

  return { list, get, undo, aside, during, session, asNew, added, wrote };
}
