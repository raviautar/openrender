// A sheet in random orders: two people, two windows and an agent in the same rows, columns and tabs, several edits in one
// request, with everything test/random-world.mjs lets go wrong, on a computer's server and on the hosted one's two
// instances. (test/sheet-merge-orders.test.mjs has every order of two writes; test/save-queue-random.test.mjs has many
// writes that never meet in a cell.) The page is what viewer/sheet.js does with an edit (apply, growStep, step), with an
// answer (onSaved, onRefused) and with somebody else's change (onChange, readStale, takeIn, followMoves).
//   SEEDS=2000 FROM=1 node --test test/sheet-random.test.mjs       more of them
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createSaveQueue } from "../viewer/save-queue.js";
import { applySheetOps, shiftSteps, normalizeBook, normalizeSheet, moveBack } from "../viewer/sheet-ops.js";
import { othersSince, rebase, stillToSend, never, sortSteps, Lost } from "../viewer/sheet-follow.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { colName, parseAddr } from "../viewer/sheet-formula.js";
import { dryRun } from "../viewer/sheet-sort.js";
import { seeds, wordsOf, same } from "./random-world.mjs";
import { retype } from "./board-random.test.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const BOOK_OPS = /^(sheet\.(add)|name\.|book\.|pivot\.add)/;
const GROWS = new Set(["cells.set", "cells.fill", "cells.copy"]);
const COLS = 6;                       // names in A, words in B to E, what reads its own row in F
const textOf = (c) => (c == null ? "" : c.f ?? (c.v == null ? "" : String(c.v)));
const rowsIn = (S) => Math.max(0, ...Object.keys(S.cells).map((a) => parseAddr(a).r + 1));
const wide = (S) => Math.max(COLS, ...Object.keys(S.cells).map((a) => parseAddr(a).c + 1));
const at = (r, c) => `${colName(c)}${r + 1}`;
const wordsAt = (S, test) => Object.entries(S.cells).filter(([a]) => { const p = parseAddr(a); return test(p.r, p.c); }).flatMap(([, c]) => wordsOf(textOf(c)));
// A row's name: the word in A; a row that has none holds nothing to a name.
const nameOf = (S, r) => { const v = S.cells[`A${r + 1}`]?.v; return typeof v === "string" && /^w\d+x$/.test(v) ? v : null; };

export const SHEET = {
  type: "sheet", ops: "sheet/ops",
  // What the page says when an edit of its own took what it hadn't seen, or found its rows gone.
  tells: /had just put|had just named|Not saved: what you put|Not saved \(/,
  start(R, w) {
    const words = [], word = () => { const x = w.word(); words.push(x); return x; };
    w.rows = new Map();                 // word -> the name of the row it was typed in
    w.reads = [];                       // {mark, name}: beside the word mark on the second tab, a formula that reads name
    const n = 5, names = Array.from({ length: n }, word), a = word(), b = word();
    w.reads.push({ mark: a, name: names[1] }, { mark: b, name: names[3] });
    const mid = names.map((k) => { const x = word(); w.rows.set(x, k); return [x, 10]; });
    return { ops: [
      { op: "sheet.rename", sheet: "s1", name: "Money" },
      { op: "cells.set", sheet: "s1", at: "A1", values: [["Name", "Word", "Amount", "", "", "Own"], ...names.map((k, i) => [k, ...mid[i], "", "", `=A${i + 2}`])] },
      { op: "table.add", sheet: "s1", id: "t1", range: `A1:C${n + 1}`, name: "Costs" },
      { op: "chart.add", sheet: "s1", id: "ch1", type: "bar", range: `A1:C${n + 1}`, at: "J2" },
      { op: "sheet.add", id: "s2", name: "Notes" },
      { op: "cells.set", sheet: "s2", at: "A1", values: [[a, "=Money!A3"], [b, "=Money!A5"]] },
    ], adds: words };
  },
  parse(files) {
    const book = normalizeBook(JSON.parse(files["project/sheet.json"] || files["sheet.json"] || '{"sheets":[]}')), sheets = {};
    for (const s of book.sheets) { const t = files[`project/sheets/${s.id}.json`] ?? files[`sheets/${s.id}.json`]; sheets[s.id] = t == null ? null : normalizeSheet(JSON.parse(t)); }
    return { book, sheets };
  },
  check({ book, sheets }) {
    const bad = book.sheets.filter((s) => !sheets[s.id]).map((s) => `the tab ${s.id} has no file`);
    if (new Set(book.sheets.map((s) => s.name.toLowerCase())).size !== book.sheets.length) bad.push("two tabs of one name");
    return bad;
  },
  // The formulas that read a row of their own still do, and a word stands in the row it was typed in, or where the cell it was
  // typed in was cut to.
  end(w, { state }) {
    const bad = [], there = new Set(Object.values(state.sheets).flatMap((S) => wordsAt(S, (r, c) => c === 0)));          // (a name written over says nothing any more)
    for (const [sid, S] of Object.entries(state.sheets)) for (const [a, c] of Object.entries(S.cells)) {
      const p = parseAddr(a), m = /^=A(\d+)$/.exec(c.f || "");
      if (m && Number(m[1]) !== p.r + 1 && !w.loose?.has("own")) bad.push(`${sid}!${a} reads row ${m[1]} (${c.f}), not its own`);
      for (const x of wordsOf(c.v)) {
        const k = w.rows.get(x), now = nameOf(S, p.r);
        if (k && there.has(k) && p.c > 0 && now !== k && !wordsOf(c.v).some((y) => w.moved?.has(y))) bad.push(`${x} (${w.typed.get(x)}) was typed in the row of ${k} and stands in that of ${now}, at ${sid}!${a}`);
        const r = w.reads.find((o) => o.mark === x && there.has(o.name)), f = r && S.cells[at(p.r, p.c + 1)]?.f;
        if (r && f) { const q = /^=(?:'?([^'!]+)'?!)?A(\d+)$/.exec(f), T = q && state.book.sheets.find((s) => s.name === q[1]); if (q && nameOf(state.sheets[T?.id] || { cells: {} }, Number(q[2]) - 1) !== r.name) bad.push(`${f} beside ${x} read ${r.name}, and reads ${T ? nameOf(state.sheets[T.id], Number(q[2]) - 1) : "nothing"} now`); }
      }
    }
    return bad;
  },
  alike(shown, now) {
    if (!same(shown.book, now.book)) return `the book ${JSON.stringify(shown.book)} | ${JSON.stringify(now.book)}`;
    for (const s of now.book.sheets) {
      const a = shown.sheets[s.id], b = now.sheets[s.id];
      if (!a || !b) return `${s.id} is ${a ? "" : "not "}here and ${b ? "" : "not "}there`;
      for (const k of new Set([...Object.keys(a.cells), ...Object.keys(b.cells)])) if (!same(a.cells[k], b.cells[k])) return `${s.id}!${k} ${JSON.stringify(a.cells[k])} | ${JSON.stringify(b.cells[k])}`;
      const rest = ({ cells, mine, ...x }) => normalizeSheet(clone({ ...x, cells: {} }));
      if (!same(rest(a), rest(b))) return `${s.id} ${JSON.stringify(rest(a))} | ${JSON.stringify(rest(b))}`;
    }
    return Object.keys(shown.sheets).length === now.book.sheets.length ? null : `tabs ${Object.keys(shown.sheets)}`;
  },
  // Whether the server can know what an edit wrote over that its page hadn't seen: it keeps that for the writes it took in
  // since it started (another instance of the hosted site, or one started again, doesn't have it), not over a sort, a tab
  // copied or put back, or a write that moved rows after it wrote.
  canTell(w, was, req) {
    let j = null; try { j = JSON.parse(req.body || req.edit?.on || "null"); } catch {}
    const on = [j?.on, ...(j?.batches || []).map((b) => b.on)].filter(Boolean), seq = Number(/"seq":(\d+)/.exec(req.text || "")?.[1]);
    if (w.hosted || !on.length || !seq) return false;
    for (let s = Math.min(...on.map((o) => o.seq)) + 1; s < seq; s++) { const e = w.told?.get(s); if (e?.at !== (w.restarts || 0) || !(e.ok || (e.by === req.page && !e.sort))) return false; }
    return !(j.batches?.length > 1);
  },
  written(w, now, req, edits) {
    const seq = Number(/"seq":(\d+)/.exec(req.text || "")?.[1]), ops = edits.flatMap((e) => { try { return JSON.parse(e.text); } catch { return []; } });
    const shifts = (o) => /^((rows|cols)\.(insert|delete|move)|undo\.(shift|move))$/.test(o.op), first = ops.findIndex((o) => !shifts(o));
    const sort = !ops.length || ops.some((o) => /sort$|^sheet\.duplicate|^undo\.deleted/.test(o.op)), ok = !sort && (first < 0 || !ops.slice(first).some((o) => shifts(o) || o.cut));
    if (seq) (w.told ||= new Map()).set(seq, { at: w.restarts || 0, by: req.page, sort, ok });
  },
  // Words an agent's write took away unseen are in its answer.
  said: (note, x) => note.includes(`"over":`) && note.includes(x),

  // ---------- a page

  open(w, p) {
    const base = `/api/artifacts/${w.id}/sheet`, SY = { ready: false, reading: null, seq: 0, run: null, stale: null, base: 0, also: null, ahead: 0 }, U = { undo: [], redo: [] };
    let model = null, engine = null, sid = null, stopped = false, lastStep = null, retry = false, n = 0;
    const moved = (w.moved ||= new Set()), loose = (w.loose ||= new Set());
    const Q = createSaveQueue({
      url: `${base}/ops`, client: p.client, storeKey: `oa-unsaved:${w.id}`, together: true, again: [409], ...p.queue,
      on: () => ({ seq: SY.base, run: SY.run, by: [p.client], ...(SY.also ? { also: SY.also } : {}) }),
      onSaved, onRefused,
    });
    p.noted(Q);
    const rid = (x) => `${x}${p.name.replace("page-", "")}q${++n}`, nextSheetId = () => rid("s");
    const withIds = (ops) => ops.map((o) => (o.sheet == null && !BOOK_OPS.test(o.op) ? { ...o, sheet: sid } : o)).map((o) => {
      if ((/^(rows|cols)\.delete$/.test(o.op) || (o.op === "undo.shift" && o.count < 0)) && !o.id) return { ...o, id: rid("d") };
      if ((o.op === "chart.add" || o.op === "table.add") && !o.id) return { ...o, id: rid(o.op[0]) };
      if ((o.op === "sheet.add" || o.op === "sheet.duplicate") && !o.id) return { ...o, id: nextSheetId() };
      return o;
    });
    const sortedOps = (ops, results) => ops.flatMap((o, i) => (o.op !== "sort" || o.order ? [o] : results[i]?.order ? [{ op: "sort", sheet: o.sheet, ...results[i] }] : []));
    const changes = (out) => out.changed.sheets.size > 0 || out.changed.book;
    const clearUndo = () => { U.undo = []; U.redo = []; };
    function newRun(run) { clearUndo(); SY.run = run; SY.seq = 0; SY.base = 0; SY.also = null; SY.stale = { all: true }; }
    function send(ops, entry, e) {
      if (!ops.length) return null;
      p.now = e;
      const b = Q.add(ops);
      p.now = null;
      if (entry) entry.batch = b;
      return b;
    }
    // e: {adds, removes, copies, label, undo}
    function apply(ops, e, { record = true, refused = "" } = {}) {
      ops = withIds(ops);
      if (record) ops = ops.map((o) => (GROWS.has(o.op) && o.grow === undefined && !(o.op === "cells.copy" && o.cut) ? { ...o, grow: false } : o));
      let out;
      try { out = applySheetOps(model, ops, { engine }); } catch (err) { p.toast(refused + err.message); return null; }
      if (!changes(out)) return out;
      engine.follow(out.changed);
      if (!model.sheets[sid]) sid = model.book.sheets[0].id;
      let entry = null;
      if (record && out.undo.length) { entry = { undo: out.undo, label: e.label }; U.undo.push(entry); if (U.undo.length > 200) U.undo.shift(); U.redo = []; }
      lastStep = entry;
      out.batch = send(sortedOps(ops, out.results), entry, e);
      if (record) growStep(out.results);
      return out;
    }
    function growStep(results) {
      const ops = results.flatMap((r) => (r?.grow ? [{ op: "ranges.grow", sheet: r.sheet, ...r.grow }] : []));
      if (ops.length) apply(ops, { label: "takes rows in" });
    }
    function sayGone(r, why = "Someone deleted the rows or columns they were in.") { if (r.gone?.length) p.toast(`Not saved: what you put in ${r.gone.join(", ")}. ${why}`); }
    function sayOver(all) {
      if (!Array.isArray(all) || !all.length) return;
      for (const o of all.filter((x) => x.tab)) p.toast(`${o.by} had just named the tab “${o.was}”, and you ${o.took ? "deleted" : "renamed"} it`);
      const rest = all.filter((x) => !x.tab), over = rest.filter((o) => !o.took);
      if (!rest.length) return;
      p.toast(`${rest.map((o) => `${o.by} had just put “${o.was}” in ${o.cell}`).join(", ")}${rest.length > over.length ? ", and it went with what you deleted" : ""}`);
      // "Put it back"
      if (over.length && w.R() < 0.3 && over.every((o) => model.sheets[o.sid])) {
        const per = new Map();
        for (const o of over) { if (!per.has(o.sid)) per.set(o.sid, {}); per.get(o.sid)[o.cell] = o.put; }
        const e = { adds: [], removes: over.flatMap((o) => wordsOf(textOf(model.sheets[o.sid].cells[o.cell]))), copies: over.flatMap((o) => wordsOf(textOf(o.put))), label: "puts it back" };
        for (const x of e.copies) moved.add(x);
        apply([...per].map(([s, cells]) => ({ op: "cells.put", sheet: s, cells })), e);
      }
    }
    function onSaved(r) {
      if (stopped) return;
      if (r.run !== SY.run) newRun(r.run);
      sayGone(r);
      sayOver(r.over);
      if (r.repeated) { SY.seq = r.seq; SY.stale = { all: true }; }
      else if (!r.unchanged) { if (r.seq !== SY.seq + 1) SY.stale = { all: true }; SY.seq = Math.max(SY.seq, r.seq); }
      if (!Q.size && !SY.stale && !SY.reading) { SY.base = SY.seq; SY.also = null; }
      if (!Q.size) refetch();
    }
    function onRefused(message, batches, { gaveUp = false, status = 0 } = {}) {
      if (stopped) return;
      p.toast(`Not saved (${batches.map((b) => b.ops[0]?.op).join("; ")}): ${message}`);
      if (gaveUp || status === 413) { sayGone({ gone: never(batches, Q.pending, model.book) }, "The rows or columns they were in couldn't be saved."); clearUndo(); }
      U.undo = U.undo.filter((e) => !batches.includes(e.batch));
      U.redo = U.redo.filter((e) => !batches.includes(e.batch));
      SY.stale = { all: true };
      if (!Q.size) refetch();
    }
    const both = (a, b) => (!a ? b : !b ? a : a.all || b.all ? { all: true } : { sheets: [...new Set([...a.sheets, ...b.sheets])], seq: Math.max(a.seq, b.seq) });
    function onChange(evt) {
      if (evt.client === p.client) return;
      if (evt.run && evt.run !== SY.run) newRun(evt.run);
      if (evt.seq && evt.seq <= SY.seq) return;
      SY.stale = both(SY.stale, evt.book || !evt.sheets ? { all: true } : { sheets: evt.sheets, seq: evt.seq || 0 });
      if (!Q.size) refetch();
    }
    async function refetch(force = false) {
      if (force) SY.stale = { all: true };
      if (!SY.ready) return;
      if (SY.reading) return SY.reading;
      SY.reading = readStale();
      try { await SY.reading; } finally { SY.reading = null; }
    }
    async function readStale() {
      retry = false;
      while (SY.stale && !Q.size && !stopped) {
        const want = SY.stale;
        SY.stale = null;
        const later = () => { SY.stale = both(SY.stale, want); };
        let d;
        try { d = await p.get(`${base}?since=${SY.base}${want.all ? "" : `&sheets=${want.sheets.join(",")}${SY.ahead ? "" : "&cells=1"}`}`); } catch { later(); retry = true; return; }
        if (stopped) return;
        if (Q.size) { later(); return; }
        if (d.run !== SY.run) { newRun(d.run); if (!want.all) continue; SY.stale = null; }
        if (d.seq < SY.seq) { later(); continue; }
        const here = model.sheets;
        if (!want.all && d.moves.some((m) => m.seq > SY.base && !want.sheets.includes(m.sheet))) { SY.stale = { all: true }; continue; }
        if (!want.all && d.book.sheets.some((s) => !d.sheets[s.id] && !here[s.id])) { SY.stale = { all: true }; continue; }
        if (d.delta) {
          if (Object.keys(d.cells).some((s) => !here[s])) { SY.stale = { all: true }; continue; }
          for (const [s, cells] of Object.entries(d.cells)) {
            const S = { ...here[s], cells: { ...here[s].cells } };
            for (const [a, cell] of Object.entries(cells)) { if (cell) S.cells[a] = cell; else delete S.cells[a]; }
            d.sheets[s] = S;
          }
        }
        takeIn(d, want);
        SY.seq = Math.max(SY.seq, want.all ? d.seq || 0 : want.seq);
        if (want.all || want.seq >= Math.max(SY.ahead, d.seq)) SY.ahead = 0; else SY.ahead = Math.max(SY.ahead, d.seq);
      }
    }
    function followMoves(d) {
      let moves = null;
      try { if (d.run === SY.run && !(d.from > SY.base)) moves = othersSince(d.moves || [], { seq: SY.base, by: [p.client], also: SY.also }); } catch (e) { if (!(e instanceof Lost)) throw e; }
      SY.base = d.seq || 0;
      SY.also = null;
      if (!moves) { clearUndo(); return; }
      const names = model.book.sheets.map(({ id, name }) => ({ id, name }));
      for (const m of moves) {
        if (m.of) continue;
        if (m.back) { clearUndo(); continue; }
        if (!names.some((s) => s.id === m.sheet)) continue;
        if (m.order) { for (const steps of [U.undo, U.redo]) sortSteps(steps, m, { sheets: names }); continue; }
        for (const steps of [U.undo, U.redo]) shiftSteps({ book: { sheets: names } }, steps, m);
        if (!m.axis) for (const s of names) if (s.id === m.sheet) s.name = m.to;
      }
      for (const s of names) if (!d.book.sheets.some((x) => x.id === s.id)) for (const steps of [U.undo, U.redo]) shiftSteps({ book: { sheets: names } }, steps, { sheet: s.id, gone: true });
    }
    function takeIn(d, want) {
      followMoves(d);
      const bookChanged = !same(d.book, model.book), touched = new Map();
      let added = false, structure = false;
      for (const [s, S] of Object.entries(d.sheets)) {
        const old = model.sheets[s];
        if (!old) { added = true; model.sheets[s] = S; continue; }
        if (!same({ ...old, cells: 0 }, { ...S, cells: 0 })) structure = true;
        touched.set(s, new Set((d.delta ? Object.keys(d.cells[s]) : [...new Set([...Object.keys(old.cells), ...Object.keys(S.cells)])]).filter((a) => !same(old.cells[a], S.cells[a]))));
        model.sheets[s] = S;
      }
      if (want.all) for (const s of Object.keys(model.sheets)) if (!d.sheets[s]) delete model.sheets[s];
      for (const s of Object.keys(model.sheets)) if (!d.book.sheets.some((x) => x.id === s)) delete model.sheets[s];
      model.book = d.book;
      engine.follow({ book: bookChanged || added || !!want.all, structure: new Set(), cells: touched, layout: new Set(structure ? ["meta"] : []) });
      if (!model.sheets[sid]) sid = model.book.sheets[0].id;
    }
    function step(from, to, verb) {
      const e = from.pop();
      if (!e) return null;
      const before = clone(model), out = apply(e.undo, { undo: true, label: `${verb}es ${e.label}` }, { record: false, refused: `Can't ${verb} that: ` });
      if (!out) { staysDone(from, e.undo); return null; }
      if (!changes(out)) { p.toast(`Can't ${verb} that: it was changed since`); return null; }
      to.push({ undo: out.undo, label: e.label, batch: out.batch });
      e.undo.forEach((o, i) => { const name = out.results[i]?.name; if (o.op === "undo.deleted" && name !== o.entry.name) shiftSteps(model, from, { sheet: o.sheet, from: o.entry.name, to: name }); });
      w.K.stepped?.(w, p, before, model, `${verb}es ${e.label}`);
      return `${verb}es ${e.label}`;
    }
    function staysDone(steps, ops) {
      for (const o of ops.slice().reverse()) if (o.op === "undo.shift" || o.op === "undo.move") shiftSteps(model, steps, { sheet: o.sheet, axis: o.axis, ...(o.op === "undo.move" ? moveBack(o.at, o.count, o.to) : { at: o.at, count: -o.count }) });
    }

    // ---------- what a person does, on the tab in front
    const S = () => model.sheets[sid], word = (r) => { const x = w.word(), k = r == null ? null : nameOf(S(), r); if (k) w.rows.set(x, k); return x; };
    const DO = {
      type(R) {
        const r = R.int(rowsIn(S()) + 1), c = 1 + R.int(COLS - 2), old = S().cells[at(r, c)], from = textOf(old);
        if (old?.f || !nameOf(S(), r)) return null;
        const t = retype(R, from, { word: () => word(r) });
        return { ops: [{ op: "cells.set", at: at(r, c), values: [[t.text || null]] }], adds: t.adds, removes: t.removes, label: `types “${t.text}” in ${at(r, c)} (was “${from}”)` };
      },
      below(R) {
        const r = rowsIn(S()), k = w.word(), x = w.word();
        if (sid !== "s1") return null;
        w.rows.set(x, k);
        return { ops: [{ op: "cells.set", at: `A${r + 1}`, values: [[k, x, 7]] }], adds: [k, x], label: `writes a row ${k} under the data at ${r + 1}` };
      },
      clear(R) {
        const r = 1 + R.int(rowsIn(S())), c = 1 + R.int(3), h = R.int(2), v = R.int(2), hit = (a, b) => a >= r && a <= r + h && b >= c && b <= c + v;
        const removes = wordsAt(S(), hit);
        return { ops: [{ op: "cells.clear", range: `${at(r, c)}:${at(r + h, c + v)}` }], removes, label: `clears ${at(r, c)}:${at(r + h, c + v)}` };
      },
      paste(R) {
        const r = 1 + R.int(rowsIn(S())), c = 1 + R.int(3), cells = {}, adds = [];
        for (const [i, j] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { const x = word(r + i); adds.push(x); cells[at(r + i, c + j)] = { v: x }; }
        return { ops: [{ op: "cells.put", cells }], adds, removes: Object.keys(cells).flatMap((a) => wordsOf(textOf(S().cells[a]))), label: `pastes at ${at(r, c)}` };
      },
      look(R) { const r = R.int(rowsIn(S()) + 1); return { ops: [{ op: "cells.format", range: `A${r + 1}:E${r + 1}`, style: R.pick([{ b: true }, { b: null }, { fill: "#ffee00" }]) }], label: `colours row ${r + 1}` }; },
      rowIn(R) {
        const r = 1 + R.int(rowsIn(S())), k = w.word();
        return { ops: [{ op: "rows.insert", at: r + 1 }, { op: "cells.set", at: `A${r + 1}`, values: [[k]] }], adds: [k], label: `puts row ${k} in at ${r + 1}` };
      },
      rowOut(R) {
        const n0 = rowsIn(S()); if (n0 < 4) return null;
        const r = 1 + R.int(n0 - 1), k = 1 + R.int(2);
        return { ops: [{ op: "rows.delete", at: r + 1, count: k }], removes: wordsAt(S(), (a) => a >= r && a < r + k), label: `deletes ${k} rows at ${r + 1}` };
      },
      rowMove(R) { const n0 = rowsIn(S()); if (n0 < 4) return null; const r = 1 + R.int(n0 - 1), to = 1 + R.int(n0); return to === r || to === r + 1 ? null : { ops: [{ op: "rows.move", at: r + 1, to: to + 1 }], label: `moves row ${r + 1} to ${to + 1}` }; },
      colIn(R) { const c = 1 + R.int(4); const widen = R.int(2) === 0; return { ops: [{ op: "cols.insert", at: colName(c), ...(widen ? { widen } : {}) }], label: `puts a column in at ${colName(c)}${widen ? ", counted by the totals" : ""}` }; },
      colOut(R) { const c = 1 + R.int(4); return { ops: [{ op: "cols.delete", at: colName(c) }], removes: wordsAt(S(), (_, b) => b === c), label: `deletes column ${colName(c)}` }; },
      // (sheet-menus.js sortRange: not when a formula anywhere would show another value after)
      sort(R) {
        const n0 = rowsIn(S()), g = { r1: 1, r2: n0 - 1, c1: 0, c2: wide(S()) + 3 }, ops = [{ op: "sort", range: `A2:${at(g.r2, g.c2)}`, by: [{ col: R.pick(["A", "B"]), desc: R() < 0.5 }], header: false, follow: true }];
        return n0 < 4 || dryRun(model, sid, g, [[1, g.r2]], ops, engine).length ? null : { ops, label: "sorts the rows" };
      },
      own(R) { const r = 1 + R.int(rowsIn(S())), a = at(r, 5), old = S().cells[a]; return old && !old.f ? null : { ops: [{ op: "cells.set", at: a, values: [[`=A${r + 1}`]] }], label: `reads its own row in ${a}` }; },
      cut(R) {
        const r = 1 + R.int(rowsIn(S())), c = 1 + R.int(3), to = at(1 + R.int(rowsIn(S()) + 2), 1 + R.int(3)), from = at(r, c), xs = wordsOf(textOf(S().cells[from]));
        if (from === to || !xs.length) return null;
        for (const x of xs) moved.add(x);
        // (cut elsewhere while somebody writes over it and takes that back: in both places)
        return { ops: [{ op: "cells.copy", from, to, cut: true }], copies: xs, removes: wordsOf(textOf(S().cells[to])), label: `cuts ${from} to ${to}` };
      },
      tab(R) {
        const how = R(), tabs = model.book.sheets, s = R.pick(tabs);
        if (how < 0.3) { const x = w.word(); return { ops: [{ op: "sheet.add", id: rid("s"), name: w.name() }], label: "adds a tab" , x }; }
        if (how < 0.6) return { ops: [{ op: "sheet.rename", sheet: s.id, name: w.name() }], label: `renames ${s.id}` };
        if (how < 0.75) return { ops: [{ op: "sheet.move", sheet: s.id, to: R.int(tabs.length) }], label: `moves the tab ${s.id}` };
        if (how < 0.85 && tabs.length > 2 && s.id !== "s1") return { ops: [{ op: "sheet.delete", sheet: s.id }], removes: wordsAt(model.sheets[s.id], () => true), label: `deletes the tab ${s.id}` };
        sid = s.id;
        return null;
      },
    };
    const MIX = [[22, "type"], [5, "below"], [4, "clear"], [5, "paste"], [4, "look"], [8, "rowIn"], [5, "rowOut"], [6, "rowMove"], [3, "colIn"], [2, "colOut"], [5, "sort"], [3, "own"], [3, "cut"], [6, "tab"]];
    return {
      SY, U,
      async start() {
        const back = await Q.recover(), first = await p.get(base);
        model = { book: first.book, sheets: first.sheets };
        engine = createEngine(model);
        Object.assign(SY, { seq: first.seq || 0, run: first.run || null, base: first.seq || 0 });
        const nowhere = [], inThem = () => wordsOf(JSON.stringify(back.waiting.map((b) => b.ops))), had = inThem();
        if (back.waiting.length) { SY.also = rebase(back.waiting, first, p.client, nowhere); Q.keep(); }
        if (nowhere.length) { const now = new Set(inThem()); for (const x of had) if (!now.has(x)) (w.saidGone ||= new Set()).add(x); }
        for (const ops of stillToSend(back.waiting)) try { applySheetOps(model, ops, { engine, undo: false }); engine.rebuild(); } catch {}
        if (back.refused.length) p.toast(`Not saved (from your last visit): ${back.refused[0]}`);
        for (const r of [...back.answers, { gone: nowhere }]) sayGone(r);
        sid = model.book.sheets[0].id;
        SY.ready = true;
        if (SY.stale && !Q.size) refetch();
      },
      shown: () => clone(model),
      busy: () => Q.size > 0 || !!SY.reading || !!SY.stale,
      edit(R) {
        const e = DO[R.of(MIX)](R);
        if (!e) return null;
        const out = apply(e.ops, { adds: [], removes: [], copies: [], ...e });
        return out && changes(out) ? e.label : null;
      },
      undo: () => step(U.undo, U.redo, "undo"), redo: () => step(U.redo, U.undo, "redo"),
      again() { Q.kick(); if (!Q.size && (retry || SY.stale)) refetch(); },
      hear(events) { for (const e of events) if (e.type === "changed" && /^(project\/)?sheet|^$/.test(e.path || "")) onChange(e); },
      poll: () => refetch(true), refresh: () => { Q.kick(); refetch(true); },
      leave() { Q.leave(); }, kill() { p.keep(Q, null, {}); },
      finish() {}, stop() { stopped = true; Q.stop(); },
    };
  },

  // ---------- an agent: on what it reads now, or read before

  async agent(w, R, { fresh }) {
    const headers = { "x-openrender-session": "agent-session-1", "x-openrender-agent": "Bot" };
    if (!w.agent || w.agent.old || fresh || R() < 0.6) { const r = await w.direct("GET", "sheet", null, headers); if (r.status !== 200) return null; w.agent = r.body; if (!fresh && R() < 0.3) return "reads"; }
    const d = w.agent, S = d.sheets.s1, n0 = rowsIn(S), x = w.word(), how = R();
    const row = (r) => { const k = nameOf(S, r); if (k) w.rows.set(x, k); };
    let e;
    if (how < 0.5) { const r = 1 + R.int(n0), c = 1 + R.int(4), old = S.cells[at(r, c)]; if (old?.f || !nameOf(S, r)) return null; row(r); e = { ops: [{ op: "cells.set", sheet: "s1", at: at(r, c), values: [[x]] }], adds: [x], removes: wordsOf(textOf(old)), label: `writes ${x} in ${at(r, c)}` }; }
    else if (how < 0.7) { const r = 1 + R.int(n0); e = { ops: [{ op: "rows.insert", sheet: "s1", at: r + 1 }, { op: "cells.set", sheet: "s1", at: `A${r + 1}`, values: [[x]] }], adds: [x], label: `puts row ${x} in at ${r + 1}` }; }
    else if (how < 0.8 && n0 > 4) { const r = 1 + R.int(n0 - 1); e = { ops: [{ op: "rows.delete", sheet: "s1", at: r + 1 }], removes: wordsAt(S, (a) => a === r), label: `deletes row ${r + 1}` }; }
    else if (how < 0.9 && n0 > 3) e = { ops: [{ op: "sort", sheet: "s1", range: `A2:${colName(wide(S) + 3)}${n0}`, by: [{ col: "A", desc: R() < 0.5 }], header: false }], label: "sorts" };
    else { const k = w.word(); w.rows.set(k, x); e = { ops: [{ op: "cells.set", sheet: "s1", at: `A${n0 + 1}`, values: [[x, k, 9]] }], adds: [x, k], label: `writes a row under the data at ${n0 + 1}` }; }
    const edit = { id: "agent's", adds: [], removes: [], copies: [], ...e, text: JSON.stringify(e.ops) };
    const r = await w.direct("POST", "sheet/ops", { ops: e.ops, as: "agent", name: "Bot", client: "agent", on: { seq: d.seq, run: d.run, by: [] } }, headers, { edit });
    w.agent = null;
    return `${e.label}${r.status === 200 ? "" : `: refused (${r.body?.error?.slice(0, 120)})`}`;
  },
};

if (process.argv[1]?.endsWith("sheet-random.test.mjs")) {
  after(() => setTimeout(() => process.exit(), 100));       // (what a closed page still waits for)
  // (before the hosted ones: a hosted server keeps this whole process to its own folders)
  test("a sheet with one page at a time and nobody else: nothing is refused, put beside or said to have changed", async () => {
    const { runs, bad } = await seeds(SHEET, { count: 4, alone: true });
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad[0]}`);
  });
  for (const hosted of [false, true]) test(`a sheet${hosted ? " on the hosted site, two instances" : ""}: everybody ends up with the same, and nothing typed is gone unsaid`, async () => {
    const { runs, edits, bad } = await seeds(SHEET, { count: hosted ? 3 : 12, hosted });
    assert.ok(edits > runs * 5, `${edits} edits`);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} went wrong\n${bad.map((m) => m.split("\n").slice(0, 2).join(" ")).join("\n").slice(0, 6000)}\n\n${bad[0]}`);
  });
}
