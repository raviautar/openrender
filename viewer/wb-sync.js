// OpenRender whiteboard: the board as the page holds it. An edit shows at once, is sent through the save queue
// (save-queue.js) until the server has it, and can be undone; what others write is read and drawn under it.
//
//   S.server  the board last read, with every saved edit of ours in it; S.rev is the revision it stands for
//   S.data    S.server with the edits on top that the server doesn't have yet (S.pending, the queue's)
//   S.undo, S.redo   [{undo, label, batch}]: undo takes the step back (board-undo.js)
//
// The server answers an edit with the revision it wrote on (prev) and the one it made (rev). When prev is not S.rev,
// someone else wrote in between, or the edit had been applied before: the board is read again. A read that one of our
// answers overtook is an old board, and is read again too; one that fails is tried until it works.

import { applyBoardOps, normalize } from "./board-ops.js";
import { undoOf } from "./board-undo.js";
import { createSaveQueue } from "./save-queue.js";

const MAX_UNDO = 300, KEPT_UNDO = 100;
const plain = (message) => String(message).replace(/^op \d+ \([^)]*\): /, "");

// read(): the server's {board, rev}. changed(): S.data is another board now. toast: ui.js's. queue: more for the save
// queue (a test's quicker waits); retry(tries): how long after a failed read the next one goes.
export function createBoardSync({
  S, id, client, read, toast, changed = () => {}, onState, queue = {}, session = null,
  retry = (tries) => Math.min(30000, 2000 * 2 ** tries),
}) {
  const Q = createSaveQueue({
    url: `/api/artifacts/${encodeURIComponent(id)}/board/ops`, client, storeKey: `oa-unsaved:${id}`,
    body: () => ({ base: S.rev }), again: [409],
    onSaved, onRefused, onState, ...queue,
  });
  Object.defineProperty(S, "pending", { get: () => Q.pending, configurable: true });
  Object.assign(S, { server: null, data: null, rev: null, undo: [], redo: [] });
  const apply = (b, ops) => applyBoardOps(b, ops, { defaultPage: S.pageId }).board;

  // ---------- reading

  let stale = false, reading = null, again = null, fails = 0;
  let answers = 0;             // answers to our edits so far
  function take(j) {
    S.server = normalize(j.board);
    S.rev = j.rev;
    rebuild();
  }
  // An edit that no longer fits (its item was deleted meanwhile) is left out; the server refuses it and says why.
  function rebuild() {
    let d = S.server;
    for (const b of Q.pending) try { d = apply(d, b.ops); } catch {}
    S.data = d;
  }
  // What the server has now, one read at a time -> true, or false when it can't be read now (it is tried again).
  function reread() {
    stale = true;
    reading ||= readStale();
    return reading;
  }
  async function readStale() {
    await null;
    try {
      while (stale) {
        clearTimeout(again);
        stale = false;
        const at = answers;
        let j;
        try { j = await read(); } catch {
          stale = true;
          again = setTimeout(reread, retry(fails++));
          return false;
        }
        fails = 0;
        if (at !== answers) { stale = true; continue; }
        take(j);
        changed();
      }
      return true;
    } finally { reading = null; }
  }

  // The first read. What an earlier visit could not send goes first, so the board read has it; what still can't be
  // sent shows on top.
  async function start() {
    const back = S.readOnly ? null : await Q.recover();
    // (said before the board is read: that may fail, and nothing would tell of them again)
    if (back?.refused.length) toast(`Some changes from your last visit couldn't be saved: ${plain(back.refused[0])}`, { error: true, ms: 8000 });
    take(await read());
    restoreHistory();
    if (back?.saved) toast("Saved what was left from your last visit");
  }

  // ---------- saving

  function onSaved(answer, batches) {
    answers++;
    // What the server says it did besides (an arrow that went, words someone wrote since): said here.
    const said = (answer.results || []).map((r) => r?.note).filter(Boolean);
    if (said.length) toast([...new Set(said)].join("; "), { ms: 10000 });
    // Something went with it that this page hadn't shown: its undo brings that back too.
    if (answer.undo && batches.length === 1) for (const e of [...S.undo, ...S.redo]) if (e.batch === batches[0]) e.undo = answer.undo;
    if (answer.rev !== S.rev) {
      let ok = !answer.repeated && answer.prev === S.rev;
      for (const b of batches) try { S.server = apply(S.server, b.ops); } catch { ok = false; }
      if (ok) S.rev = answer.rev; else stale = true;
    } else {
      // The board was read when this edit was in it and the page didn't know yet: it was drawn on top once more.
      rebuild();
      changed();
    }
    keepHistory();
    if (stale) reread();
  }
  // The server said no: the edit is taken off the screen, and its step off undo and redo.
  function onRefused(message, batches) {
    answers++;
    toast(`Not saved: ${plain(message)}`, { error: true });
    S.undo = S.undo.filter((e) => !batches.includes(e.batch));
    S.redo = S.redo.filter((e) => !batches.includes(e.batch));
    keepHistory();
    rebuild();
    changed();
    reread();
  }

  // ---------- edits

  function put(ops, board) {
    S.data = board;
    S.previewOps = null;
    const batch = Q.add(ops);
    changed();
    return batch;
  }
  // -> {board, results}, or false when the ops can't be done. record: whether it is a step to undo.
  function commit(ops, { record = true, label, quiet = false } = {}) {
    if (S.readOnly || !ops.length) return false;
    let out;
    try { out = applyBoardOps(S.data, ops, { defaultPage: S.pageId }); } catch (e) {
      if (!quiet) toast(plain(e.message), { error: true });
      return false;
    }
    const undo = record && undoOf(S.data, out.board);
    const batch = put(ops, out.board);
    if (undo) {
      S.undo.push({ undo, label, ops, batch });
      if (S.undo.length > MAX_UNDO) S.undo.shift();
      S.redo = [];
    }
    return out;
  }
  // A step that isn't the board's own (a comment moved): it brings its undo() and redo().
  function record(custom, label) {
    if (S.readOnly) return;
    S.undo.push({ custom, label });
    if (S.undo.length > MAX_UNDO) S.undo.shift();
    S.redo = [];
  }
  // A step back or forward: it takes back what the step changed and is still so, and what it took back is the way back.
  function step(from, to, verb) {
    const e = S[from].pop();
    if (!e) return;
    if (e.custom) {
      S[to].push(e);
      Promise.resolve(e.custom[verb]()).then((ok) => { if (ok === false) S[to] = S[to].filter((x) => x !== e); }, () => {});
      return;
    }
    let board = null;
    try { board = apply(S.data, [e.undo]); } catch {}
    const back = board && undoOf(S.data, board);
    if (back) S[to].push({ undo: back, label: e.label, batch: put([e.undo], board) });
    else toast(`Can't ${verb} that: it was changed since`, { error: true });
    keepHistory();
  }
  // Take the last step off undo (an edit that turned out to be nothing, like an empty text).
  function dropLastUndo(ops) {
    if (S.undo.at(-1)?.ops === ops) S.undo.pop();
  }

  // ---------- the undo list kept over a reload: the last steps, in this tab's session storage. A step takes back only
  // what is still as it left it, so the list holds whatever was written meanwhile.

  const histKey = `oa-undo:${id}`;
  const store = () => session || globalThis.sessionStorage;
  let histTimer = null;
  function keepHistory() {
    if (S.readOnly) return;
    clearTimeout(histTimer);
    histTimer = setTimeout(saveHistory, 250);
  }
  function saveHistory() {
    if (S.readOnly) return;
    clearTimeout(histTimer);
    const pack = (l) => l.filter((e) => !e.custom).slice(-KEPT_UNDO).map((e) => ({ undo: e.undo, label: e.label }));
    try {
      if (!S.undo.length && !S.redo.length) store().removeItem(histKey);
      else store().setItem(histKey, JSON.stringify({ undo: pack(S.undo), redo: pack(S.redo) }));
    } catch { /* too big or not allowed: the list lives as long as the page */ }
  }
  function restoreHistory() {
    if (S.readOnly) return;
    let h = null;
    try { h = JSON.parse(store().getItem(histKey) || "null"); } catch {}
    const steps = (l) => (Array.isArray(l) ? l.filter((e) => e?.undo?.op === "undo.board") : []);
    S.undo = steps(h?.undo);
    S.redo = steps(h?.redo);
  }

  return {
    Q, start, reread, commit, record, dropLastUndo, saveHistory,
    undo: () => step("undo", "redo", "undo"), redo: () => step("redo", "undo", "redo"),
    get stale() { return stale || !!reading; },      // the server has, or may have, more than S.server
    stop() { Q.stop(); clearTimeout(again); clearTimeout(histTimer); },
  };
}
