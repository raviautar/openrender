// A deck in random orders: two people, two windows and an agent on the same slides, notes and sections, with everything
// test/random-world.mjs lets go wrong, on a computer's server and on the hosted one's two instances. The page here does
// what viewer/slides.js does around save-queue.js (send, answerTo, goesOn, lose, rescue, run, apply, goAhead, took, step,
// saveNotes, textOf, deleteSlide, reload, refreshIfChanged, onChange, opened) and viewer/inspect.js for words on a slide
// (writeOnce, editedNow, replayNow), over deck-ops.js, deck-notes.js and board-source.js as they are.
//   SEEDS=2000 FROM=1 node --test test/deck-random.test.mjs       more of them
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createSaveQueue } from "../viewer/save-queue.js";
import { applyDeckOps, normalizeDeck, undoOf } from "../viewer/deck-ops.js";
import { notesOp, notesAgain, unseenChange } from "../viewer/deck-notes.js";
import * as B from "../viewer/board-source.js";
import { randomRun, seeds, wordsOf, same } from "./random-world.mjs";
import { retype } from "./board-random.test.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const LAYOUTS = ["title", "title-body", "quote", "blank"];
const slide = (h, p) => `<h1 class="t-h1">${h}</h1><p class="t-body" style="position: absolute; left: 100px; top: 400px">${p}</p>`;
// The things with words on a slide.
const texts = (html) => { const out = []; const walk = (n) => { for (const k of B.kids(n)) if (/^(h1|h2|h3|p|li|div)$/.test(k.tag) && !B.kids(k).length) out.push(k); else walk(k); }; walk(B.bodyOf(B.parse(html))); return out; };
const parsed = (t) => normalizeDeck(JSON.parse(t || "{}"));

export const DECK = {
  type: "slides", ops: "deck/ops",
  start(R, w) {
    const all = [], word = () => { const x = w.word(); all.push(x); return x; };
    return { ops: [
      { op: "slide.add", id: "s1", html: slide(`${word()} ${word()}`, word()), notes: `${word()} ${word()}`, index: 0 },
      { op: "slide.add", id: "s2", html: slide(word(), `${word()} ${word()}`), notes: word(), index: 1 },
      { op: "slide.add", id: "s3", html: slide(word(), word()), index: 2 },
      { op: "section.add", id: "sec1", name: w.name(), slides: ["s2"] },
    ], adds: all };
  },
  parse: (files) => ({ deck: parsed(files["project/deck.json"]), files: Object.fromEntries(Object.entries(files).filter(([f]) => /^project\/[^/]+\.html$/.test(f)).map(([f, t]) => [f.slice(8), t])) }),
  alike(shown, now) {
    if (!same(shown.deck, now.deck)) {
      for (const [i, s] of now.deck.slides.entries()) if (!same(s, shown.deck.slides[i])) return `slide ${i} ${JSON.stringify(shown.deck.slides[i])} | ${JSON.stringify(s)}`;
      return `the deck ${JSON.stringify({ ...shown.deck, slides: shown.deck.slides.length })} | ${JSON.stringify({ ...now.deck, slides: now.deck.slides.length })}`;
    }
    const plain = (t) => t == null ? null : texts(t).map((n) => B.textOf(n, t));
    for (const [f, t] of Object.entries(shown.files)) if (!same(plain(t), plain(now.files[f]))) return `on the slide ${f} are ${JSON.stringify(plain(t))} | ${JSON.stringify(plain(now.files[f]))}`;
    return null;
  },
  check({ deck, files }) {
    const bad = [];
    for (const s of deck.slides) if (files[s.file] == null) bad.push(`the slide ${s.id} has no file`);
    for (const f of Object.keys(files)) if (!deck.slides.some((s) => s.file === f)) bad.push(`the file ${f} is on no slide`);
    return bad;
  },
  others(a, b, ops) {
    const named = (s) => ops.includes(`"${s.id}"`) || ops.includes(`"${s.file}"`), out = [], sections = /"op":"(sections?\.|undo\.sections|deck\.|undo\.deck)/.test(ops);
    for (const s of a.deck.slides) {
      const now = b.deck.slides.find((x) => x.id === s.id);
      if (named(s)) continue;
      if (!now) out.push(`slide ${s.id} went`);
      else if (!same(sections ? { ...s, section: null } : s, sections ? { ...now, section: null } : now)) out.push(`slide ${s.id}: ${JSON.stringify(s)} -> ${JSON.stringify(now)}`);
      if (!/"op":"(deck\.update|undo\.deck)/.test(ops) && a.files[s.file] !== b.files[now?.file]) out.push(`what is on slide ${s.id}`);
    }
    // The ones nobody moved stand in the order they had.
    const still = (d) => d.slides.filter((s) => !named(s)).map((s) => s.id), x = still(a.deck), y = still(b.deck);
    if (!same(x.filter((k) => y.includes(k)), y.filter((k) => x.includes(k)))) out.push(`the order ${x} -> ${y}`);
    return out;
  },
  // Said by the page itself, from the server's answer to its Delete (deck-notes.js unseenChange).
  tells: /changed|went with/,
  end: (w) => w.owed.filter((o) => !o.sent && o.p.toasts.length <= o.n && !(o.p.closed && o.p.private)).map((o) => `${o.x}, typed on ${o.p.name} (${o.what}), was never sent, and nobody was told`),

  // ---------- a page

  open(w, p) {
    w.owed ||= [];
    const S = { deck: normalizeDeck({}), hashes: {}, cur: 0, frames: new Map(), texts: new Map(), known: new Map(), reads: 0, answers: 0, undo: [], redo: [], loaded: false };
    const Rw = w.R, slides = () => S.deck.slides, current = () => slides()[S.cur] || null, indexOf = (ref) => slides().findIndex((s) => s.id === ref || s.file === ref);
    const plain = (m) => String(m || "OpenRender didn't accept it").replace(/^op \d+ \([^)]*\): /, "");
    let n = 0, said = 0, saidNotes = null, stopped = false, busy = 0;
    const newId = () => `${p.name}-${++n}`, away = new Set(), todo = [];        // todo: what the page would do by a timer
    const Q = createSaveQueue({
      url: `/api/artifacts/${w.id}/deck/ops`, client: p.client, storeKey: `oa-unsaved:${w.id}`, ...p.queue,
      fetch: async (url, init) => {
        const res = await p.fetch(url, init);
        said = res.status;
        saidNotes = said === 409 ? (await res.clone().json().catch(() => null))?.notes ?? null : null;
        return res;
      },
      onSaved: (j, [b]) => { if (b.meta.recovered) reload(); },
      onRefused: (message, [b]) => { b.meta.refused = { message: plain(message), status: said, notes: saidNotes }; if (b.meta.late || b.meta.recovered) lose(b.ops, b.meta.from); if (b.meta.recovered) { saysLost(b.ops); reload(); } },
      onState: (st) => { if (st.state === "waiting") { for (const fn of [...away]) fn(); away.clear(); } },
    });
    p.noted(Q);
    const saysLost = (ops) => { if (ops.some((o) => o.op !== "slide.html")) p.toast("Not everything from your last visit was saved"); };
    const send = (ops, meta = {}, edit = null) => { p.now = edit; try { return Q.add(ops, meta); } finally { p.now = null; } };
    const LATE = Symbol("late");
    async function answerTo(b) {
      if (Q.state.state === "waiting") return LATE;
      let late;
      const gone = new Promise((res) => { late = () => res(LATE); away.add(late); });
      try { return await Promise.race([b.done, gone]); } finally { away.delete(late); }
    }
    const onTheWay = new Map();
    function goesOn(b) {
      const { file, html } = b.meta;
      b.meta.late = true;
      onTheWay.set(file, b);
      S.known.set(file, html);
      b.done.then((j) => { if (onTheWay.get(file) === b) onTheWay.delete(file); if (j) { wrote(file, html, j, b.meta.base); reloadFrame(file); } });
    }
    function wrote(file, html, j, base) {
      const behind = S.hashes?.[file] != null && S.hashes[file] !== base;
      S.texts.set(file, html); S.known.set(file, html);
      newHashes(j, [file]);
      if (behind) reloadFrame(file);
    }
    function newHashes(j, ours = (j.files || []).map((f) => f.replace(/^project\//, ""))) {
      if (!j.hashes) return;
      const was = S.hashes || {};
      S.hashes = j.hashes;
      for (const { file } of slides()) if (was[file] != null && j.hashes[file] != null && was[file] !== j.hashes[file] && !ours.includes(file)) { forget(file); reloadFrame(file); }
    }
    const lost = new Map(), htmlOps = (ops) => ops.filter((o) => o.op === "slide.html"), refOf = (o) => o.slide ?? o.file;
    function lose(ops, from = null) {
      const refs = new Set();
      for (const o of htmlOps(ops)) { refs.add(refOf(o)); lost.set(refOf(o), { html: o.html, from: lost.get(refOf(o))?.from ?? from }); }
      for (const ref of refs) if (!Q.pending.some((b) => htmlOps(b.ops).some((o) => refOf(o) === ref))) slowly(rescue(ref));
    }
    async function rescue(ref, tries = 0) {
      const { html, from } = lost.get(ref);
      lost.delete(ref);
      let say = null, need = true;
      const j = await run(async () => {
        const s = slides()[indexOf(ref)];
        const now = s ? await textOf(s.file, { fresh: true, there: true }).catch((e) => { if (e.status === 404) return null; throw e; }) : null;
        if (now == null) { say = "The slide you wrote on was deleted meanwhile. Your words are on a new slide."; return [{ op: "slide.add", html }]; }
        if (now === html) { need = false; return null; }
        reloadFrame(s.file);
        const both = from != null && tries < 3 ? B.bothChanges(from, now, html) : null;
        if (both) return [{ op: "slide.html", slide: s.id, html: both, base: B.textHash(now) }];
        say = "Someone changed this slide while you wrote. Your words are on the slide after it.";
        return [{ op: "slide.add", html, after: s.id }];
      }, { label: "puts its words back", copies: wordsOf(html) }, { refused: "Your words aren't on the slide yet" });
      if (j) { if (say) p.toast(say); for (const b of w.batchesOf(p, "")) if (b.status === "refused" && b.text.includes('"slide.html"') && b.text.includes(JSON.stringify(ref))) b.told = true; return; }      // (they are on it, with the other's)
      if (!need || lost.has(ref)) return;
      lost.set(ref, { html, from });
      todo.push(() => { if (lost.has(ref)) return rescue(ref, tries + 1); });
    }

    // ---------- frames: the slide shown and its neighbours
    // models: a frame's file as the inspector holds it; unwritten: what was typed in one and isn't written yet.
    const models = new Map(), unwritten = new Map();
    const dropDrafts = (file) => { for (const [k, d] of unwritten) if (d.file === file) unwritten.delete(k); };
    const asked = new Map(), wordsIn = (file) => busyIn.has(file) || onTheWay.has(file) || Q.pending.some((b) => b.meta.file === file), busyIn = new Map(), wantFrame = new Set();
    async function loadFrameNow(file) {
      const t = (asked.get(file) || 0) + 1; asked.set(file, t);
      if (S.frames.has(file)) S.frames.set(file, null);          // (nobody types in it until it is there: frameReady)
      try { const r = await p.fetch(`/a/${w.id}/files/project/${file}`); if (asked.get(file) !== t || !S.frames.has(file)) return; if (!r.ok) throw new Error(String(r.status)); const text = await r.text(); S.frames.set(file, text); models.set(file, text); dropDrafts(file); wantFrame.delete(file); } catch { if (asked.get(file) === t && S.frames.has(file)) wantFrame.add(file); }
    }
    function reloadFrame(file) { if (!S.frames.has(file)) return; if (S.frames.get(file) != null && wordsIn(file)) { wantFrame.add(file); return; } loadFrameNow(file); }
    function syncFrames() {
      const keep = new Set([S.cur - 1, S.cur, S.cur + 1].map((i) => slides()[i]?.file).filter(Boolean));
      for (const f of [...S.frames.keys()]) if (!keep.has(f)) { S.frames.delete(f); wantFrame.delete(f); }          // (its words may still be on their way)
      for (const f of keep) if (!S.frames.has(f)) { S.frames.set(f, null); loadFrameNow(f); }
      for (const f of keep) if (!S.known.has(f)) textOf(f).catch(() => {});
    }

    // ---------- notes
    const typedNotes = new Map(), myNotes = new Map();
    let removing = 0;
    function typeNotes(id, value, edit) {
      const t = typedNotes.get(id) || {}, s = slides().find((x) => x.id === id);
      typedNotes.set(id, { ...t, base: "base" in t ? t.base : s?.notes || "", value, timer: 1, edit: { ...t.edit, adds: [...(t.edit?.adds || []), ...edit.adds].filter((x) => value.includes(x)), removes: [...(t.edit?.removes || []), ...edit.removes] } });
      if (s) s.notes = value;
    }
    function saveNotes(only = null) {
      for (const [id, t] of typedNotes) {
        if ((only != null && id !== only) || t.timer == null) continue;
        t.timer = null;
        myNotes.set(id, t.value);
        const sent = t.value, e = t.edit, b = t.batch = send([notesOp(id, t.sent ?? t.base, sent)], {}, { ...e, label: `writes the notes “${sent}” of ${id} (began on “${t.base}”)` });
        t.sent = sent;
        for (const o of w.owed) if (o.p === p && sent.includes(o.x)) o.sent = true;
        const mine = p.last;
        b.done.then(async (j) => {
          if (stopped) return;
          const now = typedNotes.get(id);
          if (j) { if (now) { now.base = sent; now.edit = { adds: [], removes: now.edit.removes.slice(e.removes.length) }; } if (now?.batch === b && now.timer == null) typedNotes.delete(id); newHashes(j); took(j); render(); return; }
          if (now && now.batch !== b) { mine.told = true; return; }
          if (now) now.sent = null;
          if (b.meta.refused.status === 409 && now?.batch === b) {
            const theirs = b.meta.refused.notes ?? await p.get("deck").then((d) => d?.deck.slides.find((x) => x.id === id)?.notes ?? null, () => null);
            if (theirs != null && typedNotes.get(id) === now) {
              const m = notesAgain(now.base, now.timer == null ? sent : now.value, theirs);
              if (m.clash) p.toast(`Someone changed these notes while you typed; yours are kept in place of “${m.clash}”`);
              const s = slides().find((x) => x.id === id);
              if (s) s.notes = m.notes;
              mine.told = true;
              typedNotes.set(id, { ...now, base: theirs, value: m.notes, timer: 0, edit: { adds: now.edit.adds.filter((x) => m.notes.includes(x)), removes: [...now.edit.removes, ...(m.clash ? wordsOf(m.clash).filter((x) => !m.notes.includes(x)) : [])] } });
              saveNotes(id);
              return;
            }
          }
          if (now?.batch === b && now.timer == null) typedNotes.delete(id);
          p.toast(`Notes not saved: ${b.meta.refused.message}`); reload();
        });
      }
    }

    // ---------- a slide's text
    async function textOf(file, { fresh = false, there = false } = {}) {
      if (onTheWay.has(file)) return onTheWay.get(file).meta.html;
      if (!fresh && S.texts.has(file)) return S.texts.get(file);
      if (!there && Q.state.state === "waiting" && S.known.has(file)) return S.known.get(file);
      const k = S.reads;
      let t, status = 0;
      try { const r = await p.fetch(`/a/${w.id}/files/project/${file}`); if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status }); t = await r.text(); } catch (e) { status = e.status || 0; }
      if (t === undefined) throw Object.assign(new Error("the slide can't be read right now. Try again in a moment."), { status });
      if (k === S.reads) { S.texts.set(file, t); S.known.set(file, t); }
      return t;
    }
    async function textNow(file) { try { return await textOf(file, { fresh: true }); } catch (e) { if (e.status || !S.known.has(file)) throw e; return S.known.get(file); } }
    function forget(file) { S.reads++; if (file) S.texts.delete(file); else S.texts.clear(); }

    // ---------- ops, one after another
    let chain = Promise.resolve();
    const inOrder = (fn) => { const q = chain.then(() => (stopped ? null : fn())); chain = q.catch((e) => { if (!stopped) { console.error(e); p.broke = e; } }); return q; };
    const slowly = (q) => { busy++; return Promise.resolve(q).catch((e) => { if (!stopped) throw e; }).finally(() => { busy--; }); };
    function run(ops, edit, { refused = "Not saved" } = {}) {
      return slowly(inOrder(async () => {
        await editedChain;          // (slides.js finishTyping)
        saveNotes();
        let list = ops;
        if (typeof ops === "function") try { list = await ops(); } catch (e) { p.toast(`${refused}: ${e.message}`); return null; }
        if (!list?.length || stopped) return null;
        const j = await apply(list, refused, typeof edit === "function" ? edit() : edit);
        if (j?.undo.length) { S.undo.push((j.entry = { label: edit.label, ops: j.undo })); S.redo = []; }
        return j;
      }));
    }
    async function apply(ops, refused, edit) {
      ops = ops.map((o) => ({ ...o, undo: true, ...(o.id ? {} : /^(slide|section)\.add$/.test(o.op) ? { id: newId() } : {}) }));
      const before = S.deck, b = send(ops, {}, edit);
      let j = await answerTo(b);
      if (j === LATE && !b.meta.refused) j = goAhead(b, ops, refused) || await b.done;
      if (j?.ahead) return j;
      if (stopped) return null;
      if (!j || j === LATE) { p.toast(`${refused}: ${b.meta.refused.message}`); await reload(); return null; }
      if (j.repeated) {
        try { const g = applyDeckOps(before, ops, { read: (f) => S.known.get(f) ?? null }); j = { ...j, results: g.results, files: [...g.files.write.keys(), ...g.files.remove] }; } catch { j = { ...j, results: [], files: slides().map((s) => s.file) }; }
      }
      j = { ...j, undo: undoOf(j.results) };
      newHashes(j);
      took(j);
      freshen(j.files);
      return j;
    }
    function freshen(files) { for (const x of files || []) { const f = x.replace(/^project\//, ""); forget(f); reloadFrame(f); } render(); }
    function goAhead(b, ops, refused) {
      let g;
      try { g = applyDeckOps(S.deck, ops, { read: (f) => S.known.get(f) ?? null }); } catch { return null; }
      const j = { deck: g.deck, results: g.results, undo: undoOf(g.results), files: [...g.files.write.keys(), ...g.files.remove], ahead: true };
      for (const [f, html] of g.files.write) { S.texts.set(f, html); S.known.set(f, html); }
      took(j, (d) => d);
      b.meta.ahead = true;
      render();
      b.done.then((r) => {
        if (stopped) return;
        if (r) { if (j.entry && r.results && !r.repeated) j.entry.ops = undoOf(r.results); if (r.results && !r.repeated) j.landed?.(r.results); newHashes(r, j.files.map((f) => f.replace(/^project\//, ""))); took(r); freshen(j.files); return; }
        S.undo = S.undo.filter((e) => e !== j.entry); S.redo = S.redo.filter((e) => e !== j.entry);
        p.toast(`${refused}: ${b.meta.refused.message}`);
        reload();
      });
      return j;
    }
    function withAhead(deck) { for (const b of Q.pending) if (b.meta.ahead) try { deck = applyDeckOps(deck, b.ops, { read: (f) => S.known.get(f) ?? null }).deck; } catch {} return deck; }
    function took(j, all = withAhead) {
      const id = current()?.id;
      S.answers++;
      S.deck = all(normalizeDeck(j.deck));
      for (const s of slides()) if (typedNotes.has(s.id)) s.notes = typedNotes.get(s.id).value;
      if (j.hashes) S.hashes = j.hashes;
      if (j.rev) S.deckRev = j.rev;
      const i = id ? indexOf(id) : -1;
      if (i >= 0) S.cur = i;
    }
    function render() { if (S.cur >= slides().length) S.cur = Math.max(0, slides().length - 1); syncFrames(); }
    let reading = null, readAgain = false, reloadTimer = false;
    function reload() {
      readAgain = true;
      reading ||= (async () => {
        while (readAgain && !stopped) {
          readAgain = false;
          const k = S.answers;
          try { const d = await p.get("deck"); if (stopped) return; if (k !== S.answers) { readAgain = true; continue; } newHashes(d, []); took(d); } catch { reloadTimer = true; break; }
          if (!S.loaded) opened();
        }
      })().finally(() => { reading = null; if (!stopped) render(); });
      return reading;
    }

    // ---------- undo and redo, words on a slide with them
    function step(from, to, verb) {
      const e0 = S[from].at(-1);
      if (!e0) return null;
      slowly(inOrder(async () => {
        await editedChain;
        saveNotes();
        const e = S[from].at(-1);
        if (!e) return;
        S[from].pop();
        const label = `${verb}es ${e.label}`;
        if (e.ops) {
          const ops = e.ops.map((o) => (o.op === "undo.added" && myNotes.has(o.slide) ? { ...o, notes: myNotes.get(o.slide) } : o));
          const j = await apply(ops, `Can't ${verb} that`, { undo: true, removes: ops.filter((o) => o.op === "undo.added" && at(o.slide)).flatMap((o) => wordsOn(o.slide)), label });
          if (j?.undo.length) S[to].push((j.entry = { label: e.label, ops: j.undo }));
        } else {
          const why = {}, r = await write(e.file, from === "undo" ? e.undo : e.redo, { adds: [], removes: wordsOf([e.undo, e.redo]), label }, why);
          if (!r && why.said) { if (why.later) S[from].push(e); return; }
          if (!r) { p.toast("Can't undo that: the element changed since"); return; }
          S[to].push(from === "undo" ? { ...e, redo: r.before } : { ...e, undo: r.before });
        }
      }));
      return `${verb}es ${e0.label}`;
    }
    async function boardText(file, { undoing = false } = {}) {
      const b = onTheWay.get(file);
      if (b) return b.meta.html;
      if (Q.state.state === "waiting" && S.known.has(file)) return S.known.get(file);
      try { return await textOf(file, { fresh: true }); } catch (e) { if ((e.status >= 400 && e.status < 500 && (undoing || e.status !== 404)) || !S.known.has(file)) throw e; return S.known.get(file); }
    }
    async function writeBoard(file, html, base, edit, { undoing = false, keepalive = false, typed = null } = {}) {
      const ok = (j) => ({ ok: true, status: 200, j }), from = S.known.has(file) && B.textHash(S.known.get(file)) === base ? S.known.get(file) : null;
      if (keepalive) {
        const q = Q.pending.filter((b) => b.meta.file === file).pop();
        if (q?.meta.html === html) return ok({});
        const both = q?.meta.base === base && typed ? B.typedOnTop(typed, q.meta.html, html) : null;
        if (both) { html = both; base = B.textHash(q.meta.html); }
      }
      const b = send([{ op: "slide.html", slide: file, html, base }], { file, html, base, from }, edit), j = keepalive ? LATE : await answerTo(b);
      if (j === LATE && !b.meta.refused) { goesOn(b); return ok({}); }
      if (j && j !== LATE) { wrote(file, html, j, base); return ok(j); }
      if (!undoing && /^no slide /.test(b.meta.refused.message)) { lose(b.ops, from); return ok({}); }
      return { ok: false, status: b.meta.refused.status, j: { error: b.meta.refused.message } };
    }
    const queues = new Map();
    const write = (file, build, edit, why = null) => { const q = (queues.get(file) || Promise.resolve()).then(() => writeOnce(file, build, edit, why)); queues.set(file, q.catch(() => {})); return q; };
    async function writeOnce(file, build, edit, why) {
      let last = null;
      busy++; busyIn.set(file, (busyIn.get(file) || 0) + 1);
      try {
        for (let i = 0; i < 6; i++) {
          if (stopped) return null;
          let text, e;
          try { text = await boardText(file, { undoing: !!why }); } catch (err) { p.toast(err.message); if (why) Object.assign(why, { said: true, later: err.status !== 404 }); return null; }
          if (stopped) return null;
          if (last && text === last.next) return live(file, build, last);
          try { const list = typeof build === "function" ? build(text) : build, out = B.applyEdits(text, list); e = { text, next: out.text, before: out.inverse, checked: out.checked }; } catch (err) { if (!why) p.toast(`Not saved: ${err.message}`); return null; }
          if (e.next === text) return e;
          const res = await writeBoard(file, e.next, B.textHash(text), { ...edit, label: `${edit.label} (try ${i + 1})` }, { undoing: !!why }), mine = p.last;
          if (stopped) return null;
          if (res.ok) return live(file, build, e);
          last = e;
          if (res.status === 409) { edit.tries?.push(mine); for (const b of w.batchesOf(p, edit.label)) if (b.status !== "in") b.told = true; continue; }
          p.toast(`Not saved: ${res.j?.error}`);
          if (why) why.said = true;
          return null;
        }
        p.toast("Not saved: it keeps changing. Try again.");
        if (why) Object.assign(why, { said: true, later: true });
        return null;
      } finally { busy--; const k = busyIn.get(file) - 1; if (k) busyIn.set(file, k); else busyIn.delete(file); }
    }
    // The change is on the slide as its frame shows it, too (words typed in it were from the first letter).
    function live(file, build, e) {
      if (models.get(file) === e.text) models.set(file, e.next);
      const shown = build.typed ? null : S.frames.get(file);
      if (shown != null) try { S.frames.set(file, B.applyEdits(shown, typeof build === "function" ? build(shown) : build).text); } catch {}
      return e;
    }
    async function type(file, i, R) {
      const shown = S.frames.get(file), el = shown && texts(shown)[i];
      if (!el) return;
      const path = B.pathOf(el), tag = el.tag, before = B.textOf(el, shown), t = retype(R, before, w), owed = t.adds.map((x) => ({ x, p, n: p.toasts.length, what: `“${t.text}” on ${file}` }));
      for (const o of w.owed) if (o.p === p && t.removes.includes(o.x)) o.sent = true;
      w.owed.push(...owed);
      S.frames.set(file, B.applyEdits(shown, [{ path, tag, text: t.text }]).text);
      // Each element typed in waits until it is written; one typed in again has the newest words (inspect.js unwritten).
      const key = `${file}|${path}`, prev = unwritten.get(key), mine = { file, path, tag, text: t.text, owed: [...(prev?.owed || []).filter((o) => t.text.includes(o.x)), ...owed], edit: { ...t, adds: [...(prev?.edit.adds || []).filter((x) => t.text.includes(x)), ...t.adds], label: `types “${t.text}” on ${file} (was “${before}”), leaving` } };
      unwritten.set(key, mine);
      const turn = editedChain;
      return (editedChain = shownWhile(file, () => turn.then(async () => {          // (one typing after the other: inspect.js editedChain)
      if (stopped) return;
      if (!unwritten.has(key)) unwritten.set(key, mine);
      let was = before;
      try { was = B.inverseChange(models.get(file) ?? shown, { path, tag, text: "" }).text; } catch {}
      const e = await write(file, Object.assign((text) => {
        let at = path, as = tag, now = null;
        try { now = B.inverseChange(text, { path: at, tag: as, text: "" }).text; } catch {}
        if (now !== was) { const q = B.findByWords(text, as, was) || B.findByWords(text, null, was); if (q) { at = q; as = B.nodeAt(B.parse(text), q)?.tag || as; } }
        return [{ path: at, tag: as, text: t.text, was: { text: was } }];
      }, { typed: true }), { ...t, label: `types “${t.text}” on ${file} (was “${before}”)` });
      if (e) for (const o of owed) o.sent = true;
      if (unwritten.get(key) === mine) unwritten.delete(key);
      if (!e && S.frames.has(file)) loadFrameNow(file);
      if (e?.before && e.next !== e.text) { S.undo.push({ file, undo: e.before, redo: e.checked, label: `types “${t.text}” on ${file}` }); S.redo = []; }
      })));
    }
    let editedChain = Promise.resolve();
    // A slide loaded again while words typed in it are on their way is drawn once more when all of them are in (inspect.js).
    const under = new Map();
    async function shownWhile(file, fn) {
      const u = under.get(file) || { n: 0, asked: asked.get(file) };
      under.set(file, u); u.n++;
      try { return await fn(); } finally { if (!--u.n) { under.delete(file); if (asked.get(file) !== u.asked) reloadFrame(file); } }
    }

    // Words not written yet when the page goes (inspect.js saveDraftNow).
    function saveDraftNow() {
      const list = [...unwritten.values()];
      unwritten.clear();
      for (const file of new Set(list.map((d) => d.file))) {
        const of = list.filter((d) => d.file === file), model = models.get(file);
        let next = model;
        const edits = [];
        for (const d of of) { const e = { path: d.path, tag: d.tag, text: d.text }; for (const o of d.owed) o.sent = true; try { next = B.applyEdits(next, [e]).text; edits.push(e); } catch {} }
        if (next !== model) writeBoard(file, next, B.textHash(model), { adds: of.flatMap((d) => d.edit.adds), removes: of.flatMap((d) => d.edit.removes), copies: [], label: of.map((d) => d.edit.label).join(" and "), again: true }, { keepalive: true, typed: { from: model, edits } });
      }
    }

    // ---------- what a person does
    const on = () => slides().map((s) => s.id), at = (id) => slides()[indexOf(id)];
    // (one this page never read, picked in the strip: what its picture shows)
    const there = (id) => { const f = at(id)?.file, t = S.known.has(f) ? null : w.server.files()[`project/${f}`]; return t != null && B.textHash(t) === S.hashes?.[f] ? wordsOf(t) : []; };
    const wordsOn = (id) => [...there(id), ...wordsOf(S.known.get(at(id)?.file)), ...wordsOf(S.frames.get(at(id)?.file)), ...wordsOf(at(id)?.notes), ...wordsOf(typedNotes.get(id)?.base)];
    const EDITS = {
      add(R) { const x = w.word(), y = w.word(), id = newId(); return [[{ op: "slide.add", id, html: slide(x, y), ...(current() ? { after: current().id } : {}) }], { adds: [x, y], label: `adds slide ${id}` }]; },
      layout(R) { const id = newId(); return [[{ op: "slide.add", id, layout: R.pick(LAYOUTS), ...(current() ? { after: current().id } : {}) }], { label: `adds an empty slide ${id}` }]; },
      move(R) { const id = R.pick(on()), by = R.pick([-1, 1, 2]); return [() => (at(id) ? [{ op: "slide.move", slide: id, index: Math.max(0, indexOf(id) + by) }] : null), { label: `moves slide ${id} by ${by}` }]; },
      drag(R) { const [a, b] = R.some(on(), 2); return a && b && a !== b ? [[{ op: "slide.move", slide: a, before: b }], { label: `moves slide ${a} before ${b}` }] : null; },
      look(R) { const id = R.pick(on()), set = R.pick([{ skip: true }, { skip: false }, { transition: "fade" }, { transition: "none" }]); return [[{ op: "slide.update", slide: id, ...set }], { label: `${JSON.stringify(set)} on slide ${id}` }]; },
      relayout(R) { const id = R.pick(on()), layout = R.pick(LAYOUTS); return !S.known.has(at(id).file) ? null : [[{ op: "slide.layout", slide: id, layout }], { label: `makes slide ${id} a ${layout}` }]; },
      background(R) { const v = R.pick(["#ffffff", "#101010", "#ffeecc"]); return [[{ op: "deck.update", background: v }], { label: `background ${v}` }]; },
      size(R) { const v = R.pick(["16:9", "4:3"]); return [[{ op: "deck.update", size: v }], { label: `size ${v}` }]; },
      section(R) { const id = newId(), some = R.some(on()); return [[{ op: "section.add", id, name: w.name(), slides: some }], { label: `a section ${id} of ${some}` }]; },
      name(R) { const s = R.pick(S.deck.sections); return s ? [[{ op: "section.update", id: s.id, name: w.name() }], { label: `names section ${s.id}` }] : null; },
      unsection(R) { const s = R.pick(S.deck.sections); return s ? [[{ op: "section.remove", id: s.id }], { label: `takes section ${s.id} away` }] : null; },
    };
    async function duplicate(R) {
      const from = R.pick(on()), id = newId();
      let copies = [];
      await run(async () => { const s = at(from); if (!s) return null; const html = await textNow(s.file); copies = wordsOf([html, s.notes]); return [{ op: "slide.add", id, html, after: s.id, notes: s.notes, ...(s.layout ? { layout: s.layout } : {}), ...(s.section ? { section: s.section } : {}) }]; }, () => ({ copies, label: `copies slide ${from}` }));
    }
    async function remove(R) {
      const many = R() < 0.3, ids = many ? R.some(on()) : [R.pick(on())];
      if (ids.length >= slides().length || !ids[0]) return;
      const label = `deletes slide ${ids}`;
      const edit = () => ({ removes: ids.flatMap(wordsOn), label }), seen = new Map();
      const shownOf = (s) => ({ text: S.known.get(s.file) ?? S.texts.get(s.file) ?? null, hash: S.hashes?.[s.file] ?? null, notes: s.notes || "" });
      const unseenIn = (results) => (results || []).flatMap((r) => r?.undo || []).map((o) => {
        const was = o.op === "undo.removed" ? seen.get(o.slide?.id) : null;
        return was && unseenChange({ text: was.text ?? was.hash, notes: was.notes }, { text: was.text != null ? o.html : B.textHash(o.html), notes: o.slide.notes || "" });
      }).filter(Boolean)[0];
      const j = await run(async () => {
        const list = ids.map(at).filter(Boolean);
        for (const s of list) { seen.set(s.id, shownOf(s)); if (!many) try { await textNow(s.file); } catch (e) { if (e.status !== 404) throw e; } }
        return list.map((s) => ({ op: "slide.remove", slide: s.id }));
      }, edit, { refused: "Couldn't delete the slides" });
      if (!j) return;
      if (j.ahead) j.landed = (results) => { const what = unseenIn(results); if (what) p.toast(`What you deleted went with ${what} as someone changed them since you saw it`); };
      const what = unseenIn(j.results);
      if (what) p.toast(`Slides deleted, with ${what} as someone changed them since you saw it`);
    }
    function opened() {
      S.loaded = true;
      for (const b of back.waiting) {
        try { S.deck = applyDeckOps(S.deck, b.ops).deck; } catch {}
        for (const o of htmlOps(b.ops)) { Object.assign(b.meta, { file: slides()[indexOf(o.slide ?? o.file)]?.file, html: o.html }); if (b.meta.file) goesOn(b); }
      }
      lose(refusedOps);
      saysLost(refusedOps);
    }
    let back = { waiting: [], refused: [] }, refusedOps = [];
    let typingNotes = null;
    const finishNotes = () => { if (typingNotes) saveNotes(typingNotes); typingNotes = null; };
    return {
      S,
      async start() {
        back = await Q.recover();
        refusedOps = (back.refusedOps || []).flat();
        try { took(await p.get("deck")); opened(); } catch (e) { if (S.loaded) throw e; p.toast(`Couldn't open the deck: ${e.message}. Trying again.`); reloadTimer = true; }
        render();
      },
      shown: () => ({ deck: S.deck, files: Object.fromEntries([...S.frames].filter(([, t]) => t != null)) }),
      busy: () => Q.size > 0 || busy > 0 || !!reading || reloadTimer || todo.length > 0 || !S.loaded || [...typedNotes.values()].some((t) => t.timer != null) || [...S.frames.values()].some((t) => t == null) || wantFrame.size > 0,
      edit(R) {
        if (!S.loaded || !slides().length || (w.alone && removing)) return null;          // (alone, nobody types on a slide they have just deleted)
        if (R() < 0.15) { S.cur = R.int(slides().length); finishNotes(); render(); return `looks at slide ${current().id}`; }
        const s = current();
        if (R() < 0.25) {
          const t = retype(R, s.notes, w);
          typingNotes = s.id;
          for (const o of w.owed) if (o.p === p && t.removes.includes(o.x)) o.sent = true;
          w.owed.push(...t.adds.map((x) => ({ x, p, n: p.toasts.length, what: `the notes of ${s.id}` })));
          typeNotes(s.id, t.text, t);
          if (R() < 0.6) finishNotes();
          return `types the notes “${t.text}” of ${s.id}`;
        }
        if (R() < 0.3 && s) { const shown = S.frames.get(s.file); if (shown == null) return null; const k = R.int(Math.max(1, texts(shown).length)); slowly(type(s.file, k, R)); return `types on ${s.id}`; }
        const how = R.of([[5, "add"], [2, "layout"], [4, "move"], [3, "drag"], [3, "look"], [1, "relayout"], [1, "background"], [0.5, "size"], [2, "section"], [1, "name"], [1, "unsection"], [2, "duplicate"], [5, "remove"]]);
        if (how === "duplicate") { slowly(duplicate(R)); return "copies a slide"; }
        if (how === "remove") { removing++; slowly(remove(R)).finally(() => { removing--; }); return "deletes"; }
        const e = EDITS[how](R);
        if (!e) return null;
        run(...e);
        return e[1].label;
      },
      undo: () => (S.loaded ? step("undo", "redo", "undo") : null), redo: () => (S.loaded ? step("redo", "undo", "redo") : null),
      again() { Q.kick(); if (reloadTimer) { reloadTimer = false; reload(); } for (const f of todo.splice(0)) slowly(f()); for (const f of [...wantFrame]) { wantFrame.delete(f); reloadFrame(f); } },
      hear(events) {
        for (const e of events) {
          if (e.type !== "changed" || e.client === p.client) continue;
          const files = [...new Set([e.path, ...(e.files || [])])].map((x) => String(x || "").replace(/^project\//, ""));
          for (const f of files) if (/\.html$/.test(f)) { forget(f); reloadFrame(f); }
          if (files.includes("deck.json") || !files.length) reload(); else render();
        }
      },
      async poll() {
        Q.kick();
        if (Q.pending.length || !S.loaded) return;
        const k = S.answers;
        let d;
        try { d = await p.get("deck"); } catch { return; }
        if (stopped || k !== S.answers || Q.pending.length) return;
        const was = S.hashes || {}, known = new Set(slides().map((s) => s.file)), files = normalizeDeck(d.deck).slides.map((s) => s.file).filter((f) => known.has(f) && was[f] !== d.hashes?.[f]);
        if (!files.length && d.rev === S.deckRev) return;
        for (const f of files) { forget(f); reloadFrame(f); }
        S.hashes = d.hashes || S.hashes;
        took(d);
        render();
      },
      // (slides.js refresh, after its events were away)
      refresh() { Q.kick(); forget(); reload(); for (const f of S.frames.keys()) reloadFrame(f); },
      finish: finishNotes,
      // (a page that is killed was put away before: what it was writing then had its time)
      leave() { saveDraftNow(); saveNotes(); Q.leave(); }, kill() { for (const o of w.owed) if (o.p === p) o.sent = true; saveNotes(); p.keep(Q, null, {}); },
      stop() { stopped = true; Q.stop(); },
    };
  },
  // ---------- an agent

  async agent(w, R, { fresh }) {
    const headers = { "x-openrender-session": "agent-session-1", "x-openrender-agent": "Bot" };
    if (!w.agent || w.agent.old || fresh || R() < 0.7) {
      const r = await w.direct("GET", `deck?read=${encodeURIComponent('{"html":true}')}`, null, headers);
      if (r.status !== 200) return null;
      const files = {};
      for (const s of r.body.deck.slides) { const t = await w.direct("GET", `/a/${w.id}/files/project/${s.file}`, null, headers); if (t.status === 200) files[s.file] = t.text; }
      w.agent = { d: r.body.deck, files, n: w.agent?.n || 0 };
      if (!fresh && R() < 0.3) return "reads";
    }
    const A = w.agent, d = A.d, id = `ag${++A.n}`, one = R.pick(d.slides);
    if (!one) return null;
    const make = {
      add() { const x = w.word(), y = w.word(); return { ops: [{ op: "slide.add", id, html: slide(x, y), after: one.id }], adds: [x, y], label: `adds slide ${id}` }; },
      notes() { const t = retype(R, one.notes, w); return { ops: [{ op: "slide.update", slide: one.id, notes: t.text }], ...t, label: `writes the notes “${t.text}” of ${one.id}` }; },
      html() { const h = A.files[one.file], el = h && R.pick(texts(h)); if (!el) return null; const was = B.textOf(el, h), t = retype(R, was, w); return { ops: [{ op: "slide.html", slide: one.id, html: B.applyEdits(h, [{ path: B.pathOf(el), tag: el.tag, text: t.text }]).text, ...(R() < 0.5 ? { base: B.textHash(h) } : {}) }], ...t, label: `writes “${t.text}” on ${one.id}` }; },
      move() { return { ops: [{ op: "slide.move", slide: one.id, index: R.int(d.slides.length) }], label: `moves slide ${one.id}` }; },
      remove() { return d.slides.length < 3 ? null : { ops: [{ op: "slide.remove", slide: one.id }], removes: wordsOf([one.notes, A.files[one.file]]), label: `removes slide ${one.id}` }; },
      section() { return { ops: [{ op: "section.add", id, name: w.name(), slides: [one.id] }], label: `a section ${id} of ${one.id}` }; },
    };
    const e = make[R.of([[5, "add"], [5, "notes"], [6, "html"], [3, "move"], [2, "remove"], [1, "section"]])]();
    if (!e) return null;
    const r = await w.direct("POST", "deck/ops", { ops: e.ops, as: "agent", name: "Bot", client: "mcp" }, headers, { edit: { id: "agent's", adds: [], removes: [], copies: [], ...e, text: JSON.stringify(e.ops) } });
    if (r.status === 200) try { const g = applyDeckOps(d, e.ops, { read: (f) => A.files[f] ?? null }); A.d = g.deck; for (const [f, t] of g.files.write) A.files[f] = t; } catch {}
    return `${e.label}${r.status === 200 ? "" : `: refused (${r.body?.error?.slice(0, 120)})`}`;
  },
};

if (process.argv[1]?.endsWith("deck-random.test.mjs")) {
  after(() => setTimeout(() => process.exit(), 100));       // (what a closed page still waits for)
  // (before the hosted ones: a hosted server keeps this whole process to its own folders)
  test("a deck with one page at a time and nobody else: nothing is refused, put beside or said to have changed", async () => {
    const { runs, bad } = await seeds(DECK, { count: 4, alone: true });
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad[0]}`);
  });
  test("what an earlier visit left goes in after the deck was read: the page has it as the server does", async () => {
    for (const s of [930032, 930043]) await randomRun(DECK, s, {});
  });
  for (const hosted of [false, true]) test(`a deck${hosted ? " on the hosted site, two instances" : ""}: everybody ends up with the same, and nothing typed is gone unsaid`, async () => {
    const { runs, edits, bad } = await seeds(DECK, { count: hosted ? 3 : 12, hosted });
    assert.ok(edits > runs * 5, `${edits} edits`);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad.map((m) => m.split("\n").slice(0, 2).join(" ")).join("\n").slice(0, 6000)}\n\n${bad[0]}`);
  });
}
