// OpenRender design canvas: its edits on their way to the server, through the save queue (save-queue.js): canvas ops, and an
// artboard's file written from inside it (inspect.js). What design.js shows is S.server with the queue's edits on top
// (S.pending, one batch an edit: meta {files, entry, part, undoing, kept}).
//
// An artboard is written with the hash of the text its change was made from, and refused when that changed since. When
// the server can't be reached the page goes on as if it were written, and what comes next is made on that. Refused only
// then, the two changes are put together when they are in different places; else this page's go on an artboard beside it.

import { createSaveQueue } from "./save-queue.js";
import { applyEdits, withoutGone } from "./canvas-undo.js";
import { randomId } from "./canvas-ops.js";
import { textHash, bothChanges, typedOnTop } from "./board-source.js";

const SLOW = 4000;               // a write the server has not answered by then goes on by itself: the page doesn't wait
const READ_MS = 8000;            // nothing of an artboard's text for that long: it can't be read now
const READ_AGAIN_MS = 2500;      // the same, when this page knows the text from before
const KEPT = "What was changed since stays as it is";
const plain = (message) => String(message || "something went wrong").replace(/^op \d+ \([^)]*\): /, "");

// read(file, ms): an artboard's text on the server, null when it isn't there; throws when nothing comes for ms.
// reload(): the canvas read again. commit(ops, opts): an edit of this page. dropped(meta): its step leaves the undo
// list. saved(files): the files are there now, to be drawn from there. asks(file): how often its frame was asked to load,
// NaN while it isn't in. wrote(boards): the artboards it wrote whole, each {path, was, hash} (the server's answer).
export function createDesignSave({ S, id, client, toast, read, reload, commit, dropped = () => {}, saved = () => {}, asks = () => 0, wrote = () => {}, onState = () => {}, queue = {} }) {
  const away = new Set();        // called when the server can't be reached
  const Q = createSaveQueue({
    url: `/api/artifacts/${encodeURIComponent(id)}/canvas/ops`, client, storeKey: `oa-unsaved:${id}`,
    body: () => ({ base: S.rev }),
    // One of several things in it was deleted meanwhile: the rest is saved.
    async amend(message, b) {
      if (b.meta.undoing || b.meta.again || b.ops.length < 2) return null;
      b.meta.again = true;
      await reload();
      const left = withoutGone(S.server, b.ops);
      if (!left.length || left.length === b.ops.length) return null;
      toast("Part of that was deleted meanwhile; the rest is saved");
      return left;
    },
    async onSaved(j, [b]) {
      const { files = [], undoing, kept = [] } = b.meta;
      for (const f of files) S.waiting.delete(f);
      S.ackSeq = Math.max(S.ackSeq, j.seq || 0);
      // Somebody else wrote right before this: read again below, and until then this page isn't up to date (S.rev).
      const behind = S.rev != null && j.prev != null && j.prev !== S.rev;
      if (!behind) S.rev = j.rev;
      try { S.server = applyEdits(S.server, b.ops, { defaultPage: S.pageId }).canvas; } catch {}
      // Things went that this page hadn't seen yet: its Undo brings back those, not what it knew of them.
      if (j.undo && b.meta.entry && !undoing) b.meta.entry.inverse = j.undo;
      // (Written while the server was away: a frame loaded meanwhile shows the artboard without it.)
      const { file, late, recovered, drawn } = b.meta;
      saved(file && (recovered || (late && asks(file) !== drawn)) ? [...files, file] : files);
      if (Array.isArray(j.boards)) wrote(j.boards);
      // It went through before, and others may have gone on since; or the server left something as it is that this page
      // took for its own: an agent wrote it a moment before.
      const theirs = undoing && (j.kept || []).some((k) => !kept.includes(k));
      if (theirs) toast(KEPT);
      // What the server says it did besides (words written since that went with a note), and words it put together with
      // someone else's (canvas-ops.js note.update was): said, and read again.
      const said = (j.results || []).map((r) => r?.note).filter(Boolean), merged = (j.results || []).some((r) => r?.merged);
      if (said.length) toast([...new Set(said)].join("; "), { ms: 10000 });
      if (j.repeated || theirs || merged || behind) await reload();
    },
    async onRefused(message, [b], { status }) {
      const why = plain(message);
      for (const f of b.meta.files || []) S.waiting.delete(f);
      if (b.meta.file) {
        b.meta.refused = { message: why, status };
        if (b.meta.late || b.meta.recovered) lose(b);
        return;
      }
      toast(b.meta.undoing ? `Couldn't undo or redo that: ${why}` : `Not saved (${named(b.ops)}): ${why}`, { error: true, ms: 15000 });
      dropped(b.meta);
      await reload();
    },
    onState(st, was) { onState(st, was); if (st.state === "waiting") { for (const fn of [...away]) fn(); away.clear(); } },
    ...queue,
  });

  // What an edit is about, for a message about it.
  function named(ops) {
    const o = ops[0] || {}, [kind, what] = String(o.op).split("."), n = S.data?.notes?.[o.id]?.text || o.note?.text, t = S.data?.boards?.[o.file]?.title || o.entry?.title;
    const it = kind === "note" ? (n ? `the note “${String(n).replace(/\s+/g, " ").slice(0, 30)}”` : "a note") : kind === "board" ? (t ? `the artboard “${t}”` : "an artboard") : kind === "page" ? "a page" : "an edit";
    return `${{ add: "adding ", remove: "deleting " }[what] || ""}${it}${ops.length > 1 ? ` and ${ops.length - 1} more` : ""}`;
  }

  // What an earlier visit left goes first. waiting: what still can't be sent shows on top of what is read.
  async function start() {
    const back = await Q.recover();
    for (const b of back.waiting) {
      const html = b.ops.length === 1 && b.ops[0].op === "board.html" ? b.ops[0] : null;
      Object.assign(b.meta, { undoing: b.ops[0]?.op === "undo.step", kept: [], files: b.ops.filter((o) => o.op === "board.add").map((o) => o.file) }, html ? { file: html.file, html: html.html, base: html.base } : {});
      for (const f of b.meta.files) S.waiting.add(f);
      if (html) onTheWay.set(html.file, b);
    }
    return back;
  }
  // After the first read and the editor is there: says what came of it.
  function say(back) {
    if (back.saved) toast("Saved what was left from your last visit");
    const html = (ops) => ops.length && ops.every((o) => o.op === "board.html" && o.base != null);
    back.refusedOps.forEach((ops, i) => {
      if (html(ops)) for (const o of ops) lose({ ops: [o], meta: { file: o.file, html: o.html } });
      else toast(`A change from your last visit couldn't be saved (${named(ops)}): ${plain(back.refused[i])}`, { error: true, ms: 15000 });
    });
  }

  // ---------- an artboard's file

  const onTheWay = new Map();    // file -> the newest batch that writes it, not answered yet
  const known = new Map();       // file -> its text as this page last read or wrote it
  async function boardText(file) {
    const b = onTheWay.get(file);
    if (b) return b.meta.html;
    if (Q.state.state === "waiting" && known.has(file)) return known.get(file);
    let t;
    try { t = await read(file, known.has(file) ? READ_AGAIN_MS : READ_MS); } catch (e) { if (!known.has(file)) throw e; return known.get(file); }
    if (t == null) throw new Error("Couldn't read the artboard: it isn't there any more");
    known.set(file, t);
    return t;
  }
  // One artboard is selected (keys): its text is read, so its words can be typed in without a line too.
  let soon = 0;
  function selected(keys) {
    clearTimeout(soon);
    const file = keys.length === 1 && /^b:(.+)/.exec(keys[0])?.[1];
    if (file) soon = setTimeout(() => { if (!known.has(file)) boardText(file).catch(() => {}); }, 300);
  }
  // -> {ok, status, json()}, as fetch answers. keepalive: the page is going, and these are the words being typed.
  async function writeBoard(file, html, base, { keepalive = false, typed = null } = {}) {
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    let from = known.has(file) && textHash(known.get(file)) === base ? known.get(file) : null;
    const w = onTheWay.get(file);
    if (keepalive && w && w.meta.html !== html && textHash(w.meta.html) !== base) {
      // Made from the same text as a write still on its way: both changes in one, on top of that one.
      const both = typed && w.meta.base === base ? typedOnTop(typed, w.meta.html, html) : from != null ? bothChanges(from, w.meta.html, html) : null;
      if (both) { html = both; from = w.meta.html; base = textHash(from); }
    } else if (keepalive && w?.meta.html === html) return ok({});
    const b = Q.add([{ op: "board.html", file, html, base }], { file, html, base, from, drawn: asks(file) });
    onTheWay.set(file, b);
    b.done.then((j) => { if (onTheWay.get(file) === b) onTheWay.delete(file); if (j) known.set(file, html); });
    const late = keepalive || await slow(b);
    if (b.meta.refused) return { ok: false, status: b.meta.refused.status, json: async () => ({ error: b.meta.refused.message }) };
    if (late) b.meta.late = true;
    return ok({});
  }
  // true when the server can't be reached or takes too long: the queue goes on with it.
  async function slow(b) {
    if (Q.state.state === "waiting") return true;
    let late, t;
    const gone = new Promise((r) => { late = () => r(true); away.add(late); t = setTimeout(late, SLOW); });
    try { return await Promise.race([b.done.then(() => false), gone]); } finally { away.delete(late); clearTimeout(t); }
  }

  const lost = new Map();        // file -> {html: the newest, from: the text the first was made from, entry}
  const unplaced = [];           // the design couldn't be read: nowhere to put them now, so they are kept for the next visit
  function lose(b) {
    if (!S.data) { unplaced.push(...b.ops); Q.keep(unplaced); return; }
    const { file, html } = b.meta;
    lost.set(file, { html, from: lost.has(file) ? lost.get(file).from : b.meta.from ?? null });
    if (!Q.pending.some((x) => x !== b && x.meta.file === file)) rescue(file);
  }
  // Words typed in an artboard that somebody else changed in the same place (words-both.js). html: the artboard with them,
  // made from from, as it was shown.
  function keepWords(file, html, from) {
    lost.set(file, { html, from: lost.get(file)?.from ?? from });
    Promise.allSettled(Q.pending.filter((b) => b.meta.file === file).map((b) => b.done)).then(() => { if (lost.has(file)) rescue(file); });
  }
  const beside = new Map();      // file -> {file, html: the artboard beside it with his words}
  async function rescue(file, tries = 0) {
    const { html, from } = lost.get(file), mine = beside.get(file);
    // (he typed on in what is on an artboard beside it by now: these go there too)
    if (mine && mine.html === from && S.data?.boards?.[mine.file]) {
      lost.delete(file);
      const base = textHash(from), b = Q.add([{ op: "board.html", file: mine.file, html, base }], { file: mine.file, html, base, from, late: true });
      mine.html = html;
      b.done.then((j) => { if (j) saved([mine.file, file]); });
      return;
    }
    let now;
    try { now = await read(file); } catch { setTimeout(() => { if (lost.has(file)) rescue(file, tries + 1); }, 1000 * Math.min(15, 2 ** tries)); return; }
    lost.delete(file);
    if (now === html) return;
    const both = now != null && from != null ? bothChanges(from, now, html) : null;
    if (both) {
      known.set(file, now);
      const b = Q.add([{ op: "board.html", file, html: both, base: textHash(now) }], { file, html: both, base: textHash(now), from: now, late: true });
      onTheWay.set(file, b);
      b.done.then((j) => { if (onTheWay.get(file) === b) onTheWay.delete(file); if (j) { known.set(file, both); saved([file]); } });
      return;
    }
    const at = S.data?.boards?.[file], entry = at ? { ...at, x: at.x + at.w + 80, title: `${at.title || "Artboard"} (yours)` } : { x: 0, y: 0, w: 390, h: 844, title: "Your words" };
    delete entry.locked;
    const to = `yours-${randomId(8)}.dc.html`;
    if (commit([{ op: "board.add", file: to, entry, html }], { label: "Your words" })) {
      beside.set(file, { file: to, html });
      toast(at ? `Someone changed ${at.title ? `“${at.title}”` : "the artboard"} while you were typing. Your words are on an artboard beside it.` : "The artboard you wrote in was deleted. Your words are on a new one.", { ms: 12000 });
    }
    if (at) saved([file]);
  }

  // The text this page wrote that the server may not have yet: typed in the artboard, or put there with it (a paste, a
  // copy, an Undo that brings it back).
  const unsent = (file) => {
    const at = onTheWay.get(file);
    if (at) return at.meta.html;
    const added = (ops) => ops.reduce((html, o) => (o.op === "board.add" && o.file === file ? o.html ?? html : Array.isArray(o.ops) ? added(o.ops) ?? html : html), null);
    return Q.pending.reduce((html, b) => added(b.ops) ?? html, null);
  };
  return { Q, start, say, writeBoard, boardText, selected, keepWords, unsent };
}
