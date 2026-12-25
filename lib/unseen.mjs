// OpenRender: an agent never takes away what it hasn't seen. One rule for every kind of artifact, here in the server, so
// the MCP tools, the command line and the hosted site all have it. No dependencies.
//
// Each agent at work (the x-openrender-session a request names) has a list here of what it was shown: every part of the
// artifact (lib/parts.mjs; a sheet's cells: lib/unseen-cells.mjs) as it was at its last read (?read= on a GET), and what it
// wrote itself. A write of its is held against that list right before the files are written. Refused with 409, and
// nothing written, when it would
//   write over, or empty, words, a value or a setting that somebody else changed since the agent was shown it
//   write over words the agent was never shown (it never read, or its read was cut short)
//   take away a thing with words in it that changed since, or that it doesn't know of
//   fill in again what somebody took out since
// Everything else goes through: what others changed beside it stays, as every writer works on the newest files.
//
// The refusal names each part and what it says now (data: {unseen: [{part, now}], confirm}). confirm is made from just
// that, so the same write with ?confirm= goes through, and only while it still says the same. Nothing needs to be
// remembered for it: a server that started again, or another one of the hosted site's, knows it too.
//
// An agent is one by its name (x-openrender-agent, else the name its writes go by) across time: what it was shown or wrote
// in a session that was done before this one began (an earlier chat, a second connection) counts here too, so its own work
// is never "somebody else's". Two chats of one name at work at the same time are two. Kept while the server runs; a
// session that comes after a restart asks as before.
//
// Where a refusal would be wrong as often as right, the write is made and its answer says what went (replaced: [{part,
// was}]): a part this connection read in two states (a helper beside it may have done the second read), a setting it never
// saw, and whatever a client that names no session writes over.
//
// Undo has its own question for what was edited since (lib/agent-changes.mjs), so it isn't asked here.
//
//   during({session, confirm, res}, fn)  the request under way
//   look(id, scope)                      the agent is shown the artifact, or a part of it
//   own(id, author, fn)                  fn writes, at once and with the artifact's lock held: its writes are asked about, and
//                                        what it changed the agent knows. free: not asked, only known
//   mayRestore(id, author)               before a version is brought back: nothing may have been changed since it looked

import { AsyncLocalStorage } from "node:async_hooks";
import { StoreError } from "./store.mjs";
import { contentHash } from "./base.mjs";
import { partsOf, canvasParts, boardParts, deckParts, docParts, motionParts, tweakParts, dashDoc, filePart, bookParts, isWhere, boxOf, fieldOf } from "./parts.mjs";
import { cellsOf, askCells, knowCells, lookCells, movedSince, wordsIn } from "./unseen-cells.mjs";
import { earlier as sharedEarlier } from "./agent-sessions.mjs";

const MAX_AGENTS = 60;      // an agent and an artifact: the ones longest not used go
const NAMED = /^(x|y|x2|y2|w|h|parent|page|from|to|rot)$/;      // these follow when something else moves: asked about only where the agent names the thing
const CELL = /^\d+,\d+$/, MOVES_CELLS = /^(row|col)\.(add|remove)$/;
const LISTED = 8, LONG = 300;
const clip = (s) => { s = String(s).trim(); return s.length > LONG ? `${s.slice(0, LONG)}…` : s; };

// wrote(id): what the agent's own changes left, by the history kept with the render (lib/agent-changes.mjs), for a server
// that remembers nothing itself (the hosted site's): what an agent writes over there isn't said when it was its own.
export function openUnseen({ store, read, sheets, sessions = null, wrote = null }) {
  const earlier = sessions?.earlier || sharedEarlier;     // this app's sessions (lib/agent-sessions.mjs)
  const asking = new AsyncLocalStorage();
  const known = new Map();      // "<session> <artifact>" -> {parts: Map(key -> {v, shown, unsure}), all: Map(key -> v) | null, sheet?}
  const byName = new Map();     // "<agent's name>\n<artifact>" -> Map(session -> Map(key -> v)): what each session of that agent was shown or wrote
  let now = null;               // the write under way: {id, author, free}

  const session = () => asking.getStore()?.session || null;
  const mover = () => `agent-${session()}`.slice(0, 64);      // the client its sheet writes go by (lib/http.mjs), as the sheet's moves name it
  function list(id, make = true) {
    const s = session();
    if (!s) return null;
    const k = `${s} ${id}`;
    let L = known.get(k);
    if (!L && !make) return null;
    L ||= { parts: new Map(), all: null, sheet: null };
    known.delete(k); known.set(k, L);
    while (known.size > MAX_AGENTS) known.delete(known.keys().next().value);
    return L;
  }
  // The agent at work, by name, and what each of its sessions knows of the artifact. Another session of its counts only when
  // it was done before this one began (an earlier chat, a connection made again): two chats of one name at work at the
  // same time are two, so neither takes away what the other did unseen (lib/agent-sessions.mjs).
  const who = (named = null) => { const n = store.session?.name?.() || now?.author?.name || named; return typeof n === "string" && n.trim() ? n.trim().toLowerCase() : null; };
  function slots(id, make = false, named = null) {
    const n = who(named);
    if (!n || !session()) return null;
    const k = `${n}\n${id}`;
    let N = byName.get(k);
    if (!N && !make) return null;
    N ||= new Map();
    byName.delete(k); byName.set(k, N);
    while (byName.size > MAX_AGENTS) byName.delete(byName.keys().next().value);
    return N;
  }
  // What its earlier sessions knew, the latest last.
  function mates(id, make = false, named = null) {
    const N = slots(id, false, named), me = session();
    if (!me && wrote && now?.id === id) return (now.wrote ||= wrote(id));
    if (!N) return null;
    const out = new Map();
    for (const [s, known] of N) if (earlier(s, me)) for (const [k, v] of known) out.set(k, v);
    return out.size ? out : null;
  }
  // What this session knows now, kept for the agent's later sessions: a sheet's cells too, by where they were and their
  // words (an agent's next connection wrote over its own cells and was told they were somebody else's).
  function share(id, L) {
    const N = L && slots(id, true);
    if (!N) return;
    const s = session(), mine = new Map();
    for (const [k, e] of L.parts) if (e.shown && !e.unsure && e.v != null) mine.set(k, e.v);
    for (const [sid, map] of L.sheet?.tabs || []) for (const [a, e] of map) if (e.shown && !e.unsure && e.c != null) mine.set(`cell ${sid}!${a}`, e.c);
    N.delete(s); N.set(s, mine);
    while (N.size > 20) N.delete(N.keys().next().value);
  }
  const typeOf = (id) => store.get(id).type;
  const stateOf = (id) => {
    const type = typeOf(id), parts = partsOf(type, id, store.rootOf(id), read);
    parts.set("artifact\ttitle", { v: String(store.get(id).title || ""), word: true, label: "its title" });
    return { type, parts, sheet: type === "sheet" ? cellsOf(sheets, id) : null };
  };

  // ---------- what it was shown

  // scope: {} for all of it, else what the answer holds: {boxes: fn(box)}, {part: fn(key, value)}, {files: false | [paths]}, {sheet, range, cut}; none: true
  // for a list that shows nothing of it but counts as a look.
  function look(id, scope = {}) {
    if (!session()) return;
    let st;
    try { st = stateOf(id); } catch { return; }
    const L = list(id);
    const inScope = (key, v) => {
      if (scope.none) return false;
      // Its title is named in every answer that shows any of it (get_code's first line, a file's read, a list's row).
      if (key === "artifact\ttitle") return true;
      if (scope.part) return scope.part(key, v);
      const box = boxOf(key), file = box.startsWith("file ") ? box.slice(5) : null;
      if (file != null) return scope.files === true || (Array.isArray(scope.files) && scope.files.includes(file));
      return scope.boxes ? scope.boxes(box) : !scope.only;
    };
    for (const [k, { v }] of st.parts) {
      const was = L.parts.get(k);
      if (!inScope(k, v)) { if (!was) L.parts.set(k, { v, shown: false }); continue; }
      L.parts.set(k, { v, shown: true, unsure: was?.shown && was.v !== v ? true : was?.v === v ? was.unsure : false });
    }
    for (const k of [...L.parts.keys()]) if (!st.parts.has(k) && inScope(k, "")) L.parts.delete(k);
    if (st.sheet) lookCells(L, st.sheet, scope, sheets.log(id), mover());
    L.all = new Map([...st.parts].map(([k, p]) => [k, p.v]));
    L.allCells = st.sheet;
    share(id, L);
  }

  // ---------- the question

  // was, is: the parts before and after. ops: what the agent asked for. skip(key): it said what it read of that part itself.
  // whole: a thing somebody took out, put back whole, is asked about too.
  function askParts(L, was, is, { ops = [], skip = null, whole = false, N = null } = {}) {
    const out = [], named = new Set();
    for (const o of Array.isArray(ops) ? ops : []) if (o && typeof o === "object") for (const v of [o.id, o.file, o.slide, o.page, o.el, o.scene, o.caption, o.sound, ...(Array.isArray(o.ids) ? o.ids : [])]) if (typeof v === "string") named.add(v);
    const boxes = new Set([...is.keys()].map(boxOf)), moves = (Array.isArray(ops) ? ops : []).some((o) => MOVES_CELLS.test(o?.op));
    // A table's rows or columns moved: a cell whose words are still in that table is not lost.
    const held = new Map();
    if (moves) for (const [m, by] of [[was, 1], [is, -1]]) for (const [k, p] of m) if (CELL.test(fieldOf(k))) { const h = `${boxOf(k)}\t${p.v}`; held.set(h, (held.get(h) || 0) + by); }
    const asksOf = (k) => { const f = fieldOf(k); return !NAMED.test(f) || named.has(boxOf(k).replace(/^\w+ /, "")); };
    for (const [k, p] of was) {
      const a = is.get(k);
      if (a?.v === p.v || skip?.(k) || (p.unset && !session())) continue;
      let e = L?.parts.get(k);
      // Shown to it, or written by it, in another of its sessions: its own.
      if ((!e || e.v !== p.v || !e.shown || e.unsure) && N?.get(k) === p.v) e = { v: p.v, shown: true };
      const changed = !e || e.v !== p.v, gone = !boxes.has(boxOf(k));
      if (moves && CELL.test(fieldOf(k)) && !gone) { const h = `${boxOf(k)}\t${p.v}`, n = held.get(h) || 0; if (n <= 0) continue; held.set(h, n - 1); }
      const ask = p.word ? changed || !e.shown || e.unsure : !gone && changed && asksOf(k);
      // A setting it never saw: no reason to stop, but it is said.
      if (ask) out.push({ key: k, part: p.label, now: p.v, word: p.word, file: boxOf(k).startsWith("file "), tell: p.word ? !changed && (e.shown || gone) : !e && !knowsBox(L, k) });
    }
    const back = new Set(), there = whole ? new Set([...was.keys()].map(boxOf)) : null;
    for (const [k, p] of is) {
      const e = L?.parts.get(k);
      if (whole && !there.has(boxOf(k)) && e?.shown && p.word && !skip?.(k)) { if (!back.has(boxOf(k))) out.push({ key: k, part: p.label.replace(/, its [^,]*$/, ""), now: null, word: true, tell: false }); back.add(boxOf(k)); continue; }
      if (was.has(k) || !e?.shown || e.v == null || skip?.(k) || !asksOf(k) || (moves && CELL.test(fieldOf(k)))) continue;
      if (![...was.keys()].some((x) => boxOf(x) === boxOf(k))) continue;
      out.push({ key: k, part: p.label, now: null, word: p.word, tell: false });
    }
    return out;
  }
  // The agent was shown this thing, when it had no such setting yet.
  const knowsBox = (L, key) => { if (!L) return false; const b = `${boxOf(key)}\t`; for (const [k, e] of L.parts) if (e.shown && k.startsWith(b)) return true; return false; };

  // Refuses, or notes what the answer is to say. found: [{key, part, now, word, tell}]
  function settle(found, { what = "Nothing was written", moved = null } = {}) {
    const ctx = asking.getStore() || {}, tell = found.filter((f) => (f.tell || !session()) && f.now != null);
    if (tell.length && ctx.res) ctx.res.replaced = [...(ctx.res.replaced || []), ...tell.map(({ part, now, file }) => ({ part, ...(file ? {} : { was: clip(now) }) }))].slice(0, 40);
    const no = session() ? found.filter((f) => !f.tell) : [];
    if (!no.length && !moved) return;
    const confirm = contentHash(JSON.stringify([moved, no.map((f) => [f.key, f.now]).sort((a, b) => (a[0] < b[0] ? -1 : 1))]));
    if (ctx.confirm === confirm || String(ctx.confirm || "").split(" ").includes(confirm)) return;      // (with another refusal's: lib/http.mjs roomFirst)
    const lines = no.slice(0, LISTED).map((f) => `- ${f.part}${f.now == null ? ": taken out since" : f.file ? ": changed since, or not read" : `: “${clip(f.now)}”`}`);
    const said = [
      ...(no.length ? [`${what}: ${no.length === 1 ? "this is something" : "these are things"} somebody else put there that you haven't seen, and your write would undo ${no.length === 1 ? "it" : "them"}. As it is now:\n${lines.join("\n")}${no.length > LISTED ? `\n- and ${no.length - LISTED} more` : ""}`] : []),
      ...(moved ? [`${no.length ? "Also, s" : `${what}: s`}omebody put in, took out or sorted rows or columns after you read the sheet, so ${moved}. Read it again and name the cells as they are now`] : []),
    ].join("\n");
    throw new StoreError(409, `${said}${said.endsWith("now") ? "." : ""}\nWork what should stay into your change, or leave that part alone. Only if it may go, because the user said so or your write holds it already, send the same again with confirm: "${confirm}".`, { unseen: no.map((f) => ({ part: f.part, now: f.now == null ? null : f.file ? undefined : clip(f.now) })), boxes: [...new Set(no.map((f) => boxOf(f.key)))], confirm });
  }

  // ---------- where the writers ask, right before they write (lib/store.mjs, docs.mjs, dash.mjs, sheets.mjs)

  const FROM = { design: canvasParts, whiteboard: boardParts, slides: deckParts, doc: docParts, motion: motionParts, tweaks: tweakParts };
  // kind: a key of FROM; was, is: the index before and after; files: {rel: {was, is}} written or removed with it.
  store.asks = (id, kind, was, is, { ops = [], files = {}, based = [], whole = false } = {}) => {
    if (now?.id !== id || now.free) return;
    const a = FROM[kind](was), b = FROM[kind](is), type = typeOf(id);
    for (const [rel, f] of Object.entries(files)) { filePart(rel, f.was, a, type); filePart(rel, f.is, b, type); }
    settle(askParts(list(id, false), a, b, { ops, whole, N: mates(id), skip: (k) => based.includes(k) || based.includes(boxOf(k)) }));
  };
  // A refusal of the writer's own said what these parts say now (an animation's clashes), so the agent has seen them.
  store.told = (id, which) => {
    const L = now?.id === id ? list(id, false) : null;
    if (!L) return;
    const { parts } = stateOf(id), is = (k) => which(boxOf(k), fieldOf(k));
    for (const k of [...L.parts.keys()]) if (is(k) && !parts.has(k)) L.parts.delete(k);
    for (const [k, p] of parts) if (is(k)) L.parts.set(k, { v: p.v, shown: true });
  };
  // A dashboard's documents: [{rel, was, is, based}]
  store.asksDocs = (id, docs) => {
    if (now?.id !== id || now.free) return;
    const a = new Map(), b = new Map();
    for (const { rel, was, is, based } of docs) { if (based) continue; dashDoc(rel, was, a); dashDoc(rel, is, b); }
    settle(askParts(list(id, false), a, b, { N: mates(id) }));
  };
  // A sheet's ops, before they are made.
  store.asksSheet = (id, model, ops, opts) => {
    if (now?.id !== id || now.free) return;
    const L = list(id, false), log = sheets.log(id), moved = L?.sheet ? movedSince(L.sheet, log, ops, model.book) : null;
    const r = askCells(L, model, ops, log, { opts });
    if (!r) return;      // the ops are refused for a reason of their own
    const plain = (m) => new Map([...m].filter(([k]) => !r.shifted || !isWhere(k)));
    // a cell this agent saw or wrote in another of its sessions, that holds just that still, is no one else's
    const N = mates(id), theirs = (x) => { if (!N || !x.key.startsWith("cell ")) return true; const w = N.get(x.key), [sid, a] = x.key.slice(5).split("!"); return w == null || w !== wordsIn(model.sheets[sid]?.cells[a]); };
    r.found = r.found.filter(theirs);
    settle([...r.found, ...askParts(L, plain(bookParts(model)), plain(bookParts(r.after)), { ops: [], N: mates(id) })], { moved });
    if (moved) L.sheet.know = log.seq;      // it was told, and goes ahead
  };

  // A doc's section an agent replaced by its heading, where nothing is remembered of what it read (the hosted site): the
  // lines that went with it and that it didn't write itself are said. gone: [{under, line}]
  store.wroteOver = (id, gone) => {
    if (now?.id !== id || session() || !wrote) return;
    const mine = mates(id);
    settle(gone.filter((g) => !mine?.has(`line ${g.line}`)).map((g) => ({ key: `line ${g.line}`, part: `a line under “${clip(g.under)}”`, now: g.line, word: true, tell: true })));
  };

  // ---------- what it wrote

  function own(id, author, fn, { free = false } = {}) {
    if (author?.kind !== "agent" || now) return fn();
    const L = list(id);
    let before = null;
    if (L) try { before = stateOf(id); } catch { }
    now = { id, author, free };
    let out;
    try { out = fn(); } finally { now = null; }
    if (before) try { knows(id, L, before); } catch (e) { console.error(e); }
    return out;
  }
  // What changed between before and now is the agent's own doing, so it knows it: but words that were there unseen and
  // only moved stay unseen.
  function knows(id, L, before) {
    const after = stateOf(id), hidden = new Map();
    for (const [k, p] of before.parts) if (CELL.test(fieldOf(k)) && L.parts.get(k)?.v !== p.v) { const b = boxOf(k); if (!hidden.has(b)) hidden.set(b, new Set()); hidden.get(b).add(p.v); }
    for (const [k, p] of after.parts) {
      if (before.parts.get(k)?.v === p.v) continue;
      // A part of a file edited: what else is in it is as unseen as it was.
      const e = L.parts.get(k), o = before.parts.get(k);
      if (o && boxOf(k).startsWith("file ") && !(e?.shown && e.v === o.v)) { L.parts.set(k, { v: p.v, shown: false }); continue; }
      L.parts.set(k, { v: hidden.get(boxOf(k))?.has(p.v) ? null : p.v, shown: true });
    }
    for (const k of before.parts.keys()) if (!after.parts.has(k)) L.parts.delete(k);
    if (after.sheet) knowCells(L, before.sheet, after.sheet, sheets.log(id), mover());
    if (L.all) for (const [k, p] of after.parts) if (before.parts.get(k)?.v !== p.v) L.all.set(k, p.v);
    if (L.all) for (const k of before.parts.keys()) if (!after.parts.has(k)) L.all.delete(k);
    if (L.allCells && after.sheet && L.allCells.seq === before.sheet.seq) L.allCells = after.sheet;
    share(id, L);
  }
  // Made by this agent just now: it knows all of it.
  const made = (id) => { if (session()) look(id, { files: true }); };

  // ---------- a version brought back

  function mayRestore(id, author) {
    if (author?.kind !== "agent" || !session()) return;
    const st = stateOf(id), L = list(id, false), found = [];
    for (const [k, p] of st.parts) if (p.word && L?.all?.get(k) !== p.v && k !== "artifact\ttitle") found.push({ key: k, part: p.label, now: p.v, word: true, file: boxOf(k).startsWith("file ") });
    for (const [k, v] of L?.all || []) if (!st.parts.has(k)) found.push({ key: k, part: fieldOf(k) ? `${boxOf(k)}, its ${fieldOf(k)}` : boxOf(k), now: null });
    if (st.sheet) for (const [sid, cells] of Object.entries(st.sheet.cells)) for (const [a, c] of Object.entries(cells)) { const v = c.f ?? c.v, was = L?.allCells?.cells[sid]?.[a]; if (v != null && v !== "" && (was?.f ?? was?.v) !== v) found.push({ key: `${sid}!${a}`, part: a, now: String(v), word: true }); }
    settle(found, { what: "No version was brought back" });
  }
  // A single field of the artifact's own (its title).
  function askTitle(id, author, title) {
    if (author?.kind !== "agent") return;
    const cur = String(store.get(id).title || ""), part = (v) => new Map([["artifact\ttitle", { v, word: true, label: "its title" }]]);
    if (cur && title !== cur) settle(askParts(list(id, false), part(cur), part(String(title)), { N: mates(id, false, author.name) }));
  }

  // Whether it knows where the cells were that this agent read.
  const knowsCells = (id) => !!list(id, false)?.sheet;

  return { knowsCells, during: (ctx, fn) => asking.run(ctx, fn), look, own, made, mayRestore, askTitle };
}
