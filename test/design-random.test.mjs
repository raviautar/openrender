// A design in random orders: two people, two windows and an agent on the same notes, arrows, artboards and pages, with
// everything test/random-world.mjs lets go wrong, on a computer's server and on the hosted one's two instances. Saving
// is viewer/design-save.js, the ops viewer/canvas-ops.js and canvas-undo.js, an artboard's words board-source.js; around
// them the page here does what design.js (reloadData, rebuildData, commit, undoNow, refreshIfChanged, boardsWritten),
// edit.js (finishEdit, del) and inspect.js (writeOnce, editedNow) do.
//   SEEDS=2000 FROM=1 node --test test/design-random.test.mjs       more of them
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createDesignSave } from "../viewer/design-save.js";
import { applyEdits, undoOp, withoutGone } from "../viewer/canvas-undo.js";
import { applyOps, byName, duplicatePageOps, invertOps, normalize, pageOfItem, retype as turned, shownOn, withWas } from "../viewer/canvas-ops.js";
import * as B from "../viewer/board-source.js";
import { seeds, wordsOf, same } from "./random-world.mjs";
import { retype } from "./board-random.test.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const isLine = (n) => n?.kind === "arrow" || n?.kind === "line";
const page = (h, p) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><h1>${h}</h1><p>${p}</p></x-dc></body></html>`;
const words = (text) => { const x = B.kids(B.bodyOf(B.parse(text)))[0] || B.bodyOf(B.parse(text)); return B.kids(x); };
const FAR = 2 ** 30;

export const DESIGN = {
  type: "design", ops: "canvas/ops",
  start(R, w) {
    const all = [], word = () => { const x = w.word(); all.push(x); return x; };
    const sticky = (x) => ({ page: "p1", x, y: 0, w: 180, h: 180, text: `${word()} ${word()}` });
    const board = (x) => ({ page: "p1", x, y: 600, w: 390, h: 300, title: w.name() });
    return { ops: [
      { op: "page.add", page: { id: "p2", name: w.name() } },
      { op: "note.add", id: "n1", note: sticky(0) }, { op: "note.add", id: "n2", note: sticky(300) },
      { op: "note.add", id: "a1", note: { kind: "arrow", page: "p1", x: 90, y: 90, x2: 390, y2: 90, from: "n:n1", to: "n:n2" } },
      { op: "board.add", file: "one.dc.html", entry: board(0), html: page(`${word()} ${word()}`, word()) },
      { op: "board.add", file: "two.dc.html", entry: board(500), html: page(word(), word()) },
      { op: "note.add", id: "a2", note: { kind: "arrow", page: "p1", x: 90, y: 90, x2: 100, y2: 650, from: "n:n1", to: "b:one.dc.html" } },
    ], adds: all };
  },
  parse(files) {
    const c = normalize(byName(JSON.parse(files["project/canvas.json"] || "{}")));
    return { canvas: c, files: Object.fromEntries(Object.entries(files).filter(([f]) => /^project\/[^/]+\.dc\.html$/.test(f)).map(([f, t]) => [f.slice(8), t])) };
  },
  alike(shown, now) {
    const a = shown.canvas, b = now.canvas;
    for (const k of ["pages", "order", "noteOrder", "launch"]) if (!same(a[k] ?? null, b[k] ?? null)) return `${k} ${JSON.stringify(a[k])} | ${JSON.stringify(b[k])}`;
    for (const k of ["notes", "boards"]) for (const id of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) if (!same(a[k][id], b[k][id])) return `${id} ${JSON.stringify(a[k][id])} | ${JSON.stringify(b[k][id])}`;
    for (const f of Object.keys(b.boards)) if (shown.files[f] !== now.files[f]) return `the artboard ${f} shows ${JSON.stringify(shown.files[f])?.slice(100, 260)} | ${JSON.stringify(now.files[f])?.slice(100, 260)}`;
    return null;
  },
  check({ canvas: c, files }) {
    const bad = [], pages = new Set(c.pages.map((p) => p.id));
    for (const [k, all] of [["order", c.boards], ["noteOrder", c.notes]]) { if (new Set(c[k]).size !== c[k].length) bad.push(`${k} names something twice`); for (const x of c[k]) if (!all[x]) bad.push(`${k} names ${x}, which isn't there`); }
    for (const [k, it] of [...Object.entries(c.boards), ...Object.entries(c.notes)]) if (it.page !== undefined && !pages.has(it.page)) bad.push(`${k} is on page ${it.page}, which isn't there`);
    for (const f of Object.keys(c.boards)) if (files[f] == null) bad.push(`the artboard ${f} has no file`);
    for (const f of Object.keys(files)) if (!c.boards[f]) bad.push(`the file ${f} is on no page`);
    return bad;
  },
  others(a, b, ops) {
    if (/"op":"page\./.test(ops)) return [];
    const named = (id) => ops.includes(`"${id}"`) || ops.includes(`:${id}"`), out = [];
    for (const k of ["notes", "boards"]) for (const id of new Set([...Object.keys(a.canvas[k]), ...Object.keys(b.canvas[k])])) {
      const x = a.canvas[k][id], y = b.canvas[k][id];
      if (named(id) || same(x, y) || (isLine(x) && [x.from, x.to].some((e) => e && named(e.slice(2))))) continue;
      out.push(`${id}: ${JSON.stringify(x)} -> ${JSON.stringify(y)}`);
    }
    for (const f of new Set([...Object.keys(a.files), ...Object.keys(b.files)])) if (a.files[f] !== b.files[f] && !named(f)) out.push(`the artboard ${f}`);
    return out;
  },

  // ---------- a page

  end: (w) => (w.owed || []).filter((o) => !o.sent && o.p.toasts.length <= o.n && !(o.p.closed && o.p.private)).map((o) => `${o.x}, typed on ${o.p.name} (${o.what}), was never sent, and nobody was told`),
  open(w, p) {
    w.owed ||= [];
    const S = { a: { id: w.id }, readOnly: false, pageId: "p1", server: null, data: null, rev: null, waiting: new Set(), ackSeq: 0, undo: [], redo: [] };
    // models: an artboard's file as the inspector holds it; unwritten: what was typed in one and isn't written yet.
    const models = new Map(), unwritten = new Map();
    const frames = new Map(), asked = new Map(), hist = `oa-undo:${w.id}`;
    let n = 0, typing = null, seenAt = null, hashes = null, ownSeq = 0, notRead = false, behind = false, busy = 0, removing = 0, stopped = false;
    const newId = () => `${p.name}-${++n}`;
    const fetchCanvas = () => p.get("canvas");
    const loadData = async () => { let j = await fetchCanvas(); for (let i = 0; i < 5 && j.seq < S.ackSeq; i++) j = await fetchCanvas(); take(j); };
    const readFile = async (f) => { const r = await p.fetch(`/a/${w.id}/files/project/${f}`); if (r.status === 404) return null; if (!r.ok) throw Object.assign(new Error(String(r.status)), { status: r.status }); return r.text(); };
    // The artboard as its frame shows it: the last reload counts.
    async function reloadFrame(f) {
      asks.set(f, (asks.get(f) || 0) + 1);
      const t = (asked.get(f) || 0) + 1; asked.set(f, t);
      try { const text = await readFile(f); if (asked.get(f) === t) { loaded.set(f, t); if (text == null) frames.delete(f); else { frames.set(f, text); models.set(f, text); for (const [k, d] of unwritten) if (d.file === f) unwritten.delete(k); later.delete(f); } } } catch { if (asked.get(f) === t) later.add(f); }
    }
    const later = new Set();          // a frame that couldn't load: the person reloads it
    // An artboard with words typed in it on their way isn't loaded again until they are in (inspect.js shownWhile).
    const under = new Map(), asks = new Map(), loaded = new Map();
    const boardChanged = (f) => { if (!S.data?.boards[f]) return; if (under.has(f)) asks.set(f, (asks.get(f) || 0) + 1); else reloadFrame(f); };
    async function shownWhile(f, fn) {
      const u = under.get(f) || { n: 0, asked: asks.get(f) };
      under.set(f, u); u.n++;
      try { return await fn(); } finally { if (!--u.n) { under.delete(f); if (asks.get(f) !== u.asked && S.data?.boards[f]) reloadFrame(f); } }
    }

    const save = createDesignSave({
      S, id: w.id, client: p.client, toast: p.toast, commit: (...a) => commit(...a), read: readFile, queue: p.queue,
      dropped(b) { S.undo = S.undo.filter((x) => x !== b.entry); S.redo = S.redo.filter((x) => x !== b.entry); },
      reload: async () => { if (S.data) await reloadData(); },
      saved(files) { for (const f of files) boardChanged(f); },
      wrote(list) { ownSeq++; for (const b of list) if (hashes && (hashes.get(b.path) ?? null) === (b.was ?? null)) hashes.set(b.path, b.hash); },
    });
    Object.defineProperty(S, "pending", { get: () => save.Q.pending });
    p.noted(save.Q);

    let reloading = false, again = false;
    async function reloadData() {
      if (reloading) { again = true; return; }
      reloading = true;
      try {
        let tries = 0;
        do {
          again = false;
          let j;
          try { j = await fetchCanvas(); } catch { behind = true; return; }
          if (j.seq < S.ackSeq && tries++ < 5) { again = true; continue; }
          take(j);
        } while (again);
      } finally { reloading = false; }
    }
    function take(j) { S.server = normalize(j.canvas); S.rev = j.rev; behind = false; rebuild(); after(); }
    function rebuild() {
      let d = S.server;
      for (const b of S.pending) { const left = b.meta.undoing ? b.ops : withoutGone(d, b.ops); if (left.length) try { d = applyEdits(d, left, { defaultPage: S.pageId }).canvas; } catch {} }
      S.data = d;
    }
    function after() {
      if (!S.data.pages.some((x) => x.id === S.pageId)) S.pageId = S.data.pages[0].id;
      for (const f of Object.keys(S.data.boards)) if (!frames.has(f) && !asked.has(f) && !S.waiting.has(f)) reloadFrame(f);
      for (const f of [...frames.keys()]) if (!S.data.boards[f]) { frames.delete(f); asked.delete(f); }
    }
    function commit(ops, { record = true, html = {}, label, step = null } = {}) {
      if (!ops.length) return false;
      if (!step) ops = ops.map((o) => withWas(S.data, o));
      let out, inverse = null;
      try {
        out = applyEdits(S.data, ops, { defaultPage: S.pageId });
        if (!step) ops = out.ops;
        if (record) inverse = invertOps(S.data, ops, (f) => html[f]);
      } catch (e) { if (!step) p.toast(e.message); return false; }
      S.data = out.canvas;
      const batch = { files: [...out.files.write.keys()], entry: step, undoing: !!step, kept: out.kept };
      for (const f of batch.files) S.waiting.add(f);
      if (!p.now) p.now = { adds: wordsOf(ops), copies: wordsOf(ops), label: label || "?" };      // (design-save.js: words that couldn't be put in, on an artboard beside it)
      save.Q.add(ops, batch);
      p.now = null;
      if (record) { batch.entry = { ops, inverse, label }; S.undo.push(batch.entry); S.redo.length = 0; }
      after();
      return out;
    }
    const make = (e, opts) => { p.now = e; try { return commit(e.ops, { label: e.label, ...opts }) ? e.label : null; } finally { p.now = null; } };

    // An edit inside an artboard (inspect.js writeOnce): on the file as it is, again when it changed meanwhile.
    // Writes to one artboard go one after another.
    const queues = new Map();
    function write(file, ...more) {
      const run = (queues.get(file) || Promise.resolve()).then(() => (stopped ? null : writeNow(file, ...more)));
      queues.set(file, run.catch(() => {}));
      return run;
    }
    async function writeNow(file, build, edit, why = {}) {
      let last = null;
      busy++;
      try {
        for (let i = 0; i < 6; i++) {
          let text, e;
          try { text = await save.boardText(file); } catch (err) { p.toast(err.message); why.said = true; return null; }
          if (stopped) return null;
          if (last && text === last.next) { landed(file, build, last); return last; }
          try { const list = typeof build === "function" ? build(text) : build, out = B.applyEdits(text, list); e = { text, next: out.text, before: out.inverse, checked: out.checked }; } catch (err) { p.toast(`Not saved: ${err.message}`); return null; }
          if (e.next === text) return e;
          p.now = { ...edit, label: `${edit.label} (try ${i + 1})` };
          const sent = save.writeBoard(file, e.next, B.textHash(text));
          p.now = null;
          const mine = p.last, res = await sent, j = await res.json();
          if (stopped) return null;
          if (res.ok) { landed(file, build, e); return e; }
          last = e;
          if (res.status === 409) { mine.told = true; continue; }        // (tried again, on the file as it is now)
          p.toast(`Not saved: ${j?.error}`);
          return null;
        }
        p.toast("Not saved: it keeps changing. Try again.");
        return null;
      } finally { busy--; }
    }
    // The change is in the artboard as its frame shows it (words typed in it were from the first letter).
    function landed(file, build, e) {
      if (models.get(file) === e.text) models.set(file, e.next);
      const shown = build.typed ? null : frames.get(file);
      if (shown != null) try { frames.set(file, B.applyEdits(shown, typeof build === "function" ? build(shown) : build).text); } catch {}
    }
    let editedChain = Promise.resolve();
    async function retypeIn(file, i, R) {
      const shown = frames.get(file), el = shown && words(shown)[i];
      if (!el || asked.get(file) !== loaded.get(file)) return;          // (nobody types in one that is loading)
      const path = B.pathOf(el), tag = el.tag, before = B.textOf(el, shown), t = retype(R, before, w);
      frames.set(file, B.applyEdits(shown, [{ path, tag, text: t.text }]).text);
      // Each element typed in waits until it is written; one typed in again has the newest words (inspect.js unwritten).
      // (What was typed away before that is typed away in them too.)
      const key = `${file}|${path}`, prev = unwritten.get(key), mine = { file, path, tag, text: t.text, edit: { ...t, adds: [...(prev?.edit.adds || []).filter((x) => t.text.includes(x)), ...t.adds], removes: [...(prev?.edit.removes || []).filter((x) => !t.text.includes(x)), ...t.removes], label: `types “${t.text}” in ${file} (was “${before}”), leaving` } };
      unwritten.set(key, mine);
      const turn = editedChain;
      return (editedChain = shownWhile(file, () => turn.then(async () => {          // (one typing after the other: inspect.js editedChain)
      if (stopped) return;
      if (!unwritten.has(key)) unwritten.set(key, mine);
      let was = before;
      try { was = B.inverseChange(models.get(file) ?? shown, { path, tag, text: "" }).text; } catch {}
      for (const o of w.owed) if (o.p === p && t.removes.includes(o.x)) o.sent = true;
      const owed = t.adds.map((x) => ({ x, p, n: p.toasts.length, what: `“${t.text}” in ${file}` }));
      w.owed.push(...owed);
      const res = await write(file, Object.assign((text) => {
        let at = path, as = tag, now = null;
        try { now = B.inverseChange(text, { path: at, tag: as, text: "" }).text; } catch {}
        if (now !== was) { const q = B.findByWords(text, as, was) || B.findByWords(text, null, was); if (q) { at = q; as = B.nodeAt(B.parse(text), q)?.tag || as; } }
        return [{ path: at, tag: as, text: t.text, was: { text: was } }];
      }, { typed: true }), { ...t, removes: mine.edit.removes, label: `types “${t.text}” in ${file} (was “${before}”)` });
      if (res) for (const o of owed) o.sent = true;
      if (unwritten.get(key) === mine) unwritten.delete(key);
      if (!res && frames.has(file)) reloadFrame(file);
      if (res && res.before) { S.undo.push({ custom: { file, undo: res.before, redo: res.checked }, label: `types in ${file}` }); S.redo.length = 0; }
      })));
    }

    // Words not written yet when the page goes (inspect.js saveDraftNow).
    function saveDraftNow() {
      const list = [...unwritten.values()];
      unwritten.clear();
      for (const file of new Set(list.map((d) => d.file))) {
        const of = list.filter((d) => d.file === file), model = models.get(file);
        let next = model;
        const edits = [];
        for (const d of of) { const e = { path: d.path, tag: d.tag, text: d.text }; for (const o of w.owed) if (o.p === p && d.edit.adds.includes(o.x)) o.sent = true; try { next = B.applyEdits(next, [e]).text; edits.push(e); } catch {} }
        if (next === model) continue;
        p.now = { adds: of.flatMap((d) => d.edit.adds), removes: of.flatMap((d) => d.edit.removes), copies: [], label: of.map((d) => d.edit.label).join(" and ") };
        save.writeBoard(file, next, B.textHash(model), { keepalive: true, typed: { from: model, edits } });
        p.now = null;
      }
    }

    function finish() {
      const ed = typing;
      typing = null;
      if (!ed || ed.text === ed.note.text) return null;
      const now = S.data.notes[ed.id], e = { adds: ed.adds, removes: ed.removes, label: `types “${ed.text}” in ${ed.id} (began on “${ed.note.text}”)` };
      if (!now) {
        if (!ed.text.trim()) return null;
        const id = newId(), pg = S.data.pages.some((x) => x.id === ed.note.page) ? ed.note.page : S.pageId, { locked, group, ...note } = ed.note;
        return make({ ...e, ops: [{ op: "note.add", id, note: { ...note, page: pg, text: ed.text } }] });
      }
      if (!ed.text.trim()) return now.locked || (now.text || "") !== ed.note.text ? null : make({ ops: [{ op: "note.remove", id: ed.id }], removes: wordsOf(now.text), label: `empties ${ed.id}` });
      if (ed.text === now.text) return null;
      // (the page says so: "It was changed while you typed. ⌘Z brings the other words back.")
      return make({ ...e, removes: [...e.removes, ...wordsOf(now.text).filter((x) => !wordsOf(ed.note.text).includes(x))], ops: [{ op: "note.update", id: ed.id, set: { text: ed.text } }] });
    }

    const free = (b, k) => (k[0] === "n" ? b.notes[k.slice(2)] : b.boards[k.slice(2)]);
    const set = (k, v) => (k[0] === "n" ? { op: "note.update", id: k.slice(2), set: v } : { op: "board.update", file: k.slice(2), set: v });
    const EDITS = {
      add(R) { const id = newId(), x = w.word(), kind = R.pick([null, null, "title1", "rect"]); return { ops: [{ op: "note.add", id, note: { ...(kind ? { kind } : {}), page: S.pageId, x: R.int(2000), y: R.int(2000), ...(kind === "title1" ? {} : { w: 180, h: 100 }), text: x } }], adds: [x], label: `adds ${kind || "sticky"} ${id}` }; },
      connect(R, b, on) { const ends = on.filter((k) => !isLine(free(b, k))); if (ends.length < 2) return null; const from = R.pick(ends), to = R.pick(ends), id = newId(); return from === to ? null : { ops: [{ op: "note.add", id, note: { kind: "arrow", page: S.pageId, x: free(b, from).x + 5, y: free(b, from).y + 5, x2: free(b, to).x + 5, y2: free(b, to).y + 5, from, to } }], label: `connects ${from} to ${to}` }; },
      move(R, b, on) { const some = R.some(on.filter((k) => !free(b, k).locked)); const dx = R.int(500) - 200; return { ops: some.map((k) => { const it = free(b, k); return set(k, { x: it.x + dx, y: it.y + 9, ...(isLine(it) ? { x2: it.x2 + dx, y2: it.y2 + 9 } : {}) }); }), label: `moves ${some}` }; },
      resize(R, b, on) { const can = on.filter((k) => !free(b, k).locked && !isLine(free(b, k))); if (!can.length) return null; const k = R.pick(can); return { ops: [set(k, { x: free(b, k).x, y: free(b, k).y, w: 100 + R.int(500), h: 100 + R.int(500) })], label: `resizes ${k}` }; },
      look(R, b, on) { const some = R.some(on), v = R.pick([{ locked: true }, { locked: null }, { group: `g${newId()}` }, { group: null }]); return { ops: some.map((k) => set(k, v)), label: `${JSON.stringify(v)} on ${some}` }; },
      rename(R, b, on) { const can = on.filter((k) => k[0] === "b"); return can.length ? { ops: [set(R.pick(can), { title: w.name() })], label: "renames an artboard" } : null; },
      turn(R, b, on) { const can = on.filter((k) => k[0] === "n" && !isLine(free(b, k)) && !free(b, k).locked); if (!can.length) return null; const k = R.pick(can), v = turned(free(b, k), R.pick(["sticky", "title1", "rect", "oval"])); return v && Object.keys(v).length ? { ops: [set(k, v)], label: `turns ${k} into ${v.kind}` } : null; },
      order(R, b) { const l = b.noteOrder, some = l.length ? R.some(l) : [], rest = l.filter((k) => !some.includes(k)); return { ops: [{ op: "order.set", noteOrder: R() < 0.5 ? rest.concat(some) : some.concat(rest) }], label: `restacks ${some}` }; },
      page(R, b) {
        const how = R(), one = R.pick(b.pages).id, id = newId();
        if (how < 0.3) return { ops: [{ op: "page.add", page: { id, name: w.name() } }], label: `adds page ${id}` };
        if (how < 0.5) return { ops: [{ op: "page.update", id: one, set: { name: w.name() } }], label: `renames page ${one}` };
        if (how < 0.7) return { ops: [{ op: "page.move", id: one, at: R.int(3) }], label: `moves page ${one}` };
        S.pageId = one;
        return null;
      },
      topage(R, b, on) { const to = R.pick(b.pages).id, can = on.filter((k) => !free(b, k).locked); if (!can.length || to === S.pageId) return null; const k = R.pick(can); return { ops: [set(k, { page: to })], label: `puts ${k} on page ${to}` }; },
    };
    // These read the artboards' files first (design.js boardHtmls), then go in one edit.
    const SLOW = {
      async remove(R) {
        const b = S.data, on = all(b).filter((k) => !free(b, k).locked);
        if (!on.length) return;
        let gone = R.some(on);
        gone = [...new Set([...gone, ...Object.entries(b.notes).filter(([, x]) => isLine(x) && !x.locked && [x.from, x.to].some((e) => e && gone.includes(e))).map(([k]) => `n:${k}`)])];
        const html = await htmls(gone.filter((k) => k[0] === "b").map((k) => k.slice(2)));
        if (!html || stopped) return;
        const ops = gone.filter((k) => free(S.data, k)).map((k) => (k[0] === "b" ? w.K.removeBoard(k.slice(2), html[k.slice(2)]) : { op: "note.remove", id: k.slice(2) }));
        if (ops.length) make({ ops, removes: gone.flatMap((k) => (k[0] === "b" ? wordsOf(html[k.slice(2)]) : wordsOf(S.data.notes[k.slice(2)]?.text))), label: `deletes ${gone}` }, { html });
      },
      async pageaway(R) {
        const b = S.data, one = R.pick(b.pages).id;
        if (b.pages.length < 2) return;
        const files = () => Object.keys(S.data.boards).filter((f) => pageOfItem(S.data, S.data.boards[f]) === one), html = await htmls(files());
        if (!html || stopped || !S.data.pages.some((x) => x.id === one) || S.data.pages.length < 2) return;
        const notes = Object.keys(S.data.notes).filter((k) => pageOfItem(S.data, S.data.notes[k]) === one);
        make({ ops: [w.K.removePage(S.data, one, html)], removes: [...wordsOf(html), ...notes.flatMap((k) => wordsOf(S.data.notes[k].text))], label: `deletes page ${one}` }, { html });
      },
      async copy(R) {
        const one = R.pick(S.data.pages).id, html = await htmls(Object.keys(S.data.boards).filter((f) => pageOfItem(S.data, S.data.boards[f]) === one));
        if (!html || stopped || !S.data.pages.some((x) => x.id === one)) return;
        const { ops } = duplicatePageOps(S.data, one, html, { pageIdOf: newId, noteIdOf: newId });
        make({ ops, copies: wordsOf(ops), label: `copies page ${one}` });
      },
      async board() { const x = w.word(), f = `${newId()}.dc.html`; make({ ops: [{ op: "board.add", file: f, entry: { page: S.pageId, x: 0, y: 1200, w: 390, h: 300, title: w.name() }, html: page(x, "") }], adds: [x], label: `adds artboard ${f}` }); },
      async type(R) { const f = R.pick(Object.keys(S.data.boards)); if (f && !S.data.boards[f].locked) await retypeIn(f, R.int(2), R); },
    };
    async function htmls(files) { const out = {}; try { for (const f of files) { let t = null; for (let i = 0; i < 2 && t == null; i++) t = await readFile(f).catch((e) => { const mine = save.unsent(f); if (mine == null) throw e; return mine; }) ?? save.unsent(f); if (t == null) throw new Error("gone"); out[f] = save.unsent(f) ?? t; } } catch (e) { p.toast(`Couldn't: ${e.message}`); return null; } return out; }
    const all = (b) => [...Object.keys(b.notes).filter((k) => pageOfItem(b, b.notes[k]) === S.pageId).map((k) => "n:" + k), ...Object.keys(b.boards).filter((k) => pageOfItem(b, b.boards[k]) === S.pageId).map((k) => "b:" + k)];
    const slowly = (label, f) => { busy++; f.catch((e) => { if (!stopped) p.toast(e.message); if (process.env.TRACE) w.say(`      ${p.name} ${label}: ${e.stack}`); }).finally(() => { busy--; }); return label; };

    // Undo and redo (design.js undoNow, redoNow; inspect.js replayNow)
    function step(from, to, verb) {
      const e = S[from].pop();
      if (!e) return null;
      const label = `${verb} ${e.label}`;
      if (e.custom) {
        S[to].push(e);
        const list = from === "undo" ? e.custom.undo : e.custom.redo, why = {};
        slowly(label, write(e.custom.file, list, { adds: [], removes: wordsOf([e.custom.undo, e.custom.redo]), label }, why).then((r) => { if (!r) S[to] = S[to].filter((x) => x !== e); if (!r && why.said) S[from].push(e); else if (r?.before) e.custom = from === "undo" ? { ...e.custom, redo: r.before } : { ...e.custom, undo: r.before }; }));
        return label;
      }
      p.now = { undo: true, removes: wordsOf([e.ops, e.inverse]), label };
      const ops = from === "undo" ? e.inverse : e.ops, left = from === "undo" ? e.ops : e.inverse;
      const out = !!ops?.length && commit([undoOp(ops, left, S.pageId)], { record: false, step: e });
      p.now = null;
      if (!out) { p.toast("Can't undo that: it was changed since"); return null; }
      S[to].push(e);
      if (out.kept.length) p.toast("What was changed since stays as it is");
      return label;
    }

    return {
      async start() {
        const back = await save.start();
        await w.K.opened?.(save, back);
        if (w.hosted) written();          // (before any artboard is asked for)
        try { await loadData(); } catch (e) { save.say(back); throw e; }
        try { const h = JSON.parse(p.session.getItem(hist) || "null"); if (h?.rev === S.rev) { S.undo = h.undo; S.redo = h.redo; } } catch {}
        save.say(back);
      },
      S, commit: (ops, opts) => make({ ops, label: "an edit" }, opts), redone: () => step("redo", "undo", "does again"),      // (for test/design-together.test.mjs)
      shown: () => ({ canvas: S.data, files: Object.fromEntries(frames) }),
      busy: () => save.Q.size > 0 || busy > 0 || reloading,
      edit(R) {
        if (!S.data || (w.alone && removing)) return null;          // (alone, nobody changes what they have just deleted)
        if (typing) { if (R() < 0.4) { const t = retype(R, typing.text, w); typing.text = t.text; typing.adds = [...typing.adds, ...t.adds].filter((x) => t.text.includes(x)); typing.removes.push(...t.removes); return null; } return finish(); }
        const b = S.data, on = all(b);
        if (R() < 0.3) {
          const can = Object.keys(b.notes).filter((k) => !isLine(b.notes[k]) && pageOfItem(b, b.notes[k]) === S.pageId);
          if (!can.length) return null;
          const id = R.pick(can), note = { ...clone(b.notes[id]), text: b.notes[id].text || "" };
          typing = { id, note, ...retype(R, note.text, w) };
          return R() < 0.6 ? finish() : null;
        }
        if (R() < 0.35) { const k = R.of([[5, "type"], [4, "remove"], [1, "pageaway"], [1, "copy"], [2, "board"]]); removing++; return slowly(`${k}s`, SLOW[k](R).finally(() => { removing--; })); }
        const e = on.length || R() < 0.5 ? EDITS[on.length ? R.of([[5, "add"], [3, "connect"], [7, "move"], [2, "resize"], [3, "look"], [1, "rename"], [2, "turn"], [2, "order"], [2, "page"], [1, "topage"]]) : R.pick(["add", "page"])](R, b, on) : null;
        return e && e.ops.length ? make(e) : null;
      },
      undo: () => (typing ? null : step("undo", "redo", "undoes")),
      redo: () => (typing ? null : step("redo", "undo", "does again")),
      again() { save.Q.kick(); for (const f of later) boardChanged(f); },
      hear(events) {
        for (const e of events) {
          if (e.type !== "changed") continue;
          if (e.path === "project/canvas.json" || e.path === "" || e.path === "project") { if (e.client === p.client) continue; reloadData(); for (const f of e.files || []) boardChanged(f.slice(8)); } else if (/^project\/.*\.dc\.html$/.test(e.path)) boardChanged(e.path.slice(8));
        }
      },
      async poll(at) {
        save.Q.kick();
        const is = () => S.pending.length || typing;
        if (is() || (at != null && at === seenAt)) return;
        let j;
        try { j = await fetchCanvas(); } catch { return; }
        if (is()) return;
        if (j.rev !== S.rev) { S.ackSeq = 0; await loadData(); }
        const all = await written();
        for (const f of later) boardChanged(f);
        if (all !== false) seenAt = at ?? null;
      },
      async refresh() { S.ackSeq = 0; try { await loadData(); } catch { behind = true; } for (const f of Object.keys(S.data?.boards || {})) boardChanged(f); },
      finish, leave() { saveDraftNow(); finish(); save.Q.leave(); if (!S.undo.length && !S.redo.length) return; try { const pack = (l) => l.filter((e) => !e.custom).map((e) => ({ ops: e.ops, inverse: e.inverse, label: e.label })); p.session.setItem(hist, JSON.stringify({ rev: S.rev, undo: pack(S.undo), redo: pack(S.redo) })); } catch {} },
      kill() { for (const o of w.owed) if (o.p === p) o.sent = true; const ed = typing, ops = ed && S.data.notes[ed.id] && ed.text !== ed.note.text && ed.text.trim() ? [w.K.typedOp(ed)] : null; p.keep(save.Q, ops, { adds: ed?.adds, removes: ed?.removes, label: `types “${ed?.text}” in ${ed?.id}` }); },
      stop() { stopped = true; save.Q.stop(); },
    };
    async function written() {
      let list = null;
      const seq = ownSeq, there = new Set(asks.keys());
      try { list = await p.get("files?times=1"); } catch {}
      if (!list || seq !== ownSeq || S.pending.length) { notRead ||= !hashes; return false; }
      const was = hashes;
      hashes = new Map(list.filter((f) => f?.hash).map((f) => [f.path, f.hash]));
      for (const [k, h] of hashes) if ((was?.has(k) ? was.get(k) !== h : was ? there.has(k.slice(8)) : notRead || asks.has(k.slice(8))) && /\.dc\.html$/.test(k)) boardChanged(k.slice(8));
      notRead = false;
    }
  },
  // As edit.js del, page-list.js and edit.js typedOps make them.
  removeBoard: (file, html) => ({ op: "board.remove", file, was: { html: B.textHash(html) } }),
  removePage: (c, id, html) => ({ op: "page.remove", id, force: true, was: shownOn(c, id, Object.fromEntries(Object.entries(html).map(([f, t]) => [f, B.textHash(t)]))) }),
  typedOp: (ed) => ({ op: "note.update", id: ed.id, set: { text: ed.text }, was: { text: ed.note.text } }),

  // ---------- an agent

  async agent(w, R, { fresh }) {
    const headers = { "x-openrender-session": "agent-session-1", "x-openrender-agent": "Bot" };
    if (!w.agent || w.agent.old || fresh || R() < 0.7) {
      const r = await w.direct("GET", "canvas?read=1", null, headers);
      if (r.status !== 200) return null;
      w.agent = { c: r.body.canvas, n: w.agent?.n || 0 };
      if (!fresh && R() < 0.3) return "reads";
    }
    const A = w.agent, c = A.c, id = `ag${++A.n}`, pg = R.pick(c.pages).id, notes = Object.keys(c.notes), files = Object.keys(c.boards), texts = notes.filter((k) => !isLine(c.notes[k]) && c.notes[k].text != null);
    const make = {
      add() { const x = w.word(); return { ops: [{ op: "note.add", id, note: { page: pg, x: R.int(3000), y: 0, w: 180, h: 180, text: x } }], adds: [x], label: `adds ${id}` }; },
      write() { if (!texts.length) return null; const k = R.pick(texts), t = retype(R, c.notes[k].text, w); return { ops: [{ op: "note.update", id: k, set: { text: t.text } }], ...t, label: `writes “${t.text}” in ${k}` }; },
      move() { if (!notes.length) return null; const k = R.pick(notes); return isLine(c.notes[k]) ? null : { ops: [{ op: "note.update", id: k, set: { x: R.int(3000), y: R.int(3000) } }], label: `moves ${k}` }; },
      place() { if (!files.length) return null; const f = R.pick(files); return { ops: [{ op: "board.update", file: f, set: { x: R.int(3000), y: R.int(3000) } }], label: `moves ${f}` }; },
      board() { const x = w.word(); return { ops: [{ op: "board.add", file: `${id}.dc.html`, entry: { page: pg, x: 0, y: 2000, w: 390, h: 300, title: w.name() }, html: page(x, "") }], adds: [x], label: `adds artboard ${id}` }; },
      remove() { if (!notes.length) return null; const k = R.pick(notes); return { ops: [{ op: "note.remove", id: k }], removes: wordsOf(c.notes[k].text), label: `removes ${k}` }; },
      page() { return { ops: [{ op: "page.add", page: { id, name: w.name() } }], label: `adds page ${id}` }; },
      async html() {
        if (!files.length) return null;
        const f = R.pick(files), r = await w.direct("GET", `/a/${w.id}/files/project/${f}?read=1`, null, headers, { plain: true });
        if (r.status !== 200) return null;
        const el = words(r.text)[0], was = B.textOf(el, r.text), t = retype(R, was, w);
        return { ops: [{ op: "board.html", file: f, html: B.applyEdits(r.text, [{ path: B.pathOf(el), tag: el.tag, text: t.text }]).text, base: B.textHash(r.text) }], ...t, label: `writes “${t.text}” in ${f}` };
      },
    };
    const e = await make[R.of([[5, "add"], [6, "write"], [4, "move"], [2, "place"], [2, "board"], [2, "remove"], [1, "page"], [5, "html"]])]();
    if (!e) return null;
    const r = await w.direct("POST", "canvas/ops", { ops: e.ops, as: "agent", name: "Bot", client: "mcp" }, headers, { edit: { id: "agent's", adds: [], removes: [], copies: [], ...e, text: JSON.stringify(e.ops) } });
    if (r.status === 200) try { A.c = applyOps(c, e.ops).canvas; } catch {}
    return `${e.label}${r.status === 200 ? "" : `: refused (${r.body?.error?.slice(0, 120)})`}`;
  },
};

if (process.argv[1]?.endsWith("design-random.test.mjs")) {
  after(() => setTimeout(() => process.exit(), 100));       // (what a closed page still waits for)
  // (before the hosted ones: a hosted server keeps this whole process to its own folders)
  test("a design with one page at a time and nobody else: nothing is refused, put beside or said to have changed", async () => {
    const { runs, bad } = await seeds(DESIGN, { count: 4, alone: true });
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad[0]}`);
  });
  for (const hosted of [false, true]) test(`a design${hosted ? " on the hosted site, two instances" : ""}: everybody ends up with the same, and nothing typed is gone unsaid`, async () => {
    const { runs, edits, bad } = await seeds(DESIGN, { count: hosted ? 3 : 12, hosted });
    assert.ok(edits > runs * 5, `${edits} edits`);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad.map((m) => m.split("\n").slice(0, 2).join(" ")).join("\n").slice(0, 6000)}\n\n${bad[0]}`);
  });
}
