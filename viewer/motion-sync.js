// OpenRender motion: the animation as its page has it, and how it goes to the server and back. Each edit is a list of ops
// (motion-ops.js): put on the page's copy at once, sent in order (save-queue.js), and put by the server on top of what it
// has, so an agent's edit to something else stays. Undo takes one step back on what is there now.
//
//   const sync = createMotionSync({id, client, read, changed(), onState, toast, queue})
//   await sync.load()                 sync.m: the animation with every edit made here; sync.info: the rest of the answer
//   sync.edit(ops, {join})            an edit; join: a name, steps in a row with the same one are one to undo
//   sync.preview(ops) / preview(null) what it looks like while something is dragged: nothing is kept
//   sync.undo(), sync.redo(), sync.canUndo, sync.canRedo
//   sync.pull()                       somebody else changed it: read again, with what isn't saved yet put on top
//   sync.settled()                    a promise: everything is saved (false: it can't be right now)

import { createSaveQueue } from "./save-queue.js";
import { applyOps, patchOf, undoMotion, same, OpError } from "./motion-ops.js";

const MAX_UNDO = 200, JOIN_MS = 1500;

export function createMotionSync({ id, client, read, changed = () => {}, onState = () => {}, toast = () => {}, queue = {} }) {
  const S = { m: null, info: null, before: [], after: [], state: { state: "idle" } };
  let kept = null;                  // the animation without what is being dragged
  let pulling = null, again = false, at = 0;
  const Q = createSaveQueue({
    url: `/api/artifacts/${encodeURIComponent(id)}/motion/ops`, client, storeKey: `oa-unsaved:${id}`,
    onSaved: (r) => { if (S.info) Object.assign(S.info, { hash: r.hash, version: r.version }); if (r.merged) pull(); },
    onRefused: (message) => { toast(`Not saved: ${String(message).replace(/^Op \d+ \([^)]*\): /, "")}`, { error: true, ms: 6000 }); pull(); },
    onState: (s, was) => { S.state = s; onState(s, was); if (s.state === "idle" && again) pull(); }, ...queue,
  });
  const put = (m) => { S.m = m; if (kept) kept = null; changed(); };

  // What an earlier visit couldn't send goes first, so what is read has it.
  async function load({ recover = true } = {}) {
    const back = recover ? await Q.recover() : null, r = await read();
    if (back?.saved) toast("Saved what was left from your last visit.");
    if (back?.refused.length) toast(`Some changes from your last visit couldn't be saved: ${back.refused[0]}`, { error: true, ms: 8000 });
    S.info = r;
    S.m = r.motion;
    for (const b of back?.waiting || []) try { S.m = applyOps(S.m, b.ops).motion; } catch {}
    kept = null;
    return r;
  }
  function edit(ops, { join = null } = {}) {
    const was = kept || S.m;
    let next;
    try { next = applyOps(was, ops).motion; } catch (e) { if (!(e instanceof OpError)) throw e; preview(null); toast(e.message.replace(/^Op \d+ \([^)]*\): /, ""), { error: true }); return false; }
    if (same(next, was)) { preview(null); return false; }
    const last = S.before.at(-1), now = Date.now();
    if (join && last?.join === join && now - at < JOIN_MS && !S.after.length) last.to = next;
    else { S.before.push({ from: was, to: next, join }); if (S.before.length > MAX_UNDO) S.before.shift(); }
    at = now;
    S.after = [];
    put(next);
    Q.add(ops);
    return true;
  }
  function preview(ops) {
    if (!ops) { if (kept) { S.m = kept; kept = null; changed(); } return; }
    const was = kept || S.m;
    try { const next = applyOps(was, ops).motion; kept = was; S.m = next; changed(); } catch (e) { if (!(e instanceof OpError)) throw e; }
  }
  function step(from, to, back) {
    const s = from.pop();
    if (!s) return false;
    preview(null);
    const was = S.m, next = back ? undoMotion(was, s.from, s.to) : undoMotion(was, s.to, s.from);
    if (same(next, was)) return step(from, to, back);      // nothing of it is left: the step before it
    to.push(s);
    at = 0;
    put(next);
    Q.add([patchOf(was, next)]);
    return true;
  }
  // Read again once what was made here is saved; an edit made while it was read goes first.
  function pull() {
    again = true;
    pulling ||= (async () => {
      try {
        while (again) {
          again = false;
          if (!(await settled())) { again = true; return false; }      // onState comes back to it
          const h = S.info?.hash, r = await read();
          if (Q.pending?.length || kept || (S.info?.hash !== h && S.info?.hash !== r.hash)) { again = true; await new Promise((f) => setTimeout(f, 200)); continue; }
          S.info = r;
          if (!same(r.motion, S.m)) put(r.motion);
          else changed();
        }
        return true;
      } finally { pulling = null; }
    })();
    return pulling;
  }
  function settled(ms = 8000) {
    return new Promise((resolve) => {
      const t0 = Date.now(), look = () => { if (!Q.pending?.length) resolve(true); else if (Date.now() - t0 > ms) resolve(false); else setTimeout(look, 60); };
      look();
    });
  }
  return Object.defineProperties({ load, edit, preview, pull, settled, queue: Q, undo: () => step(S.before, S.after, true), redo: () => step(S.after, S.before, false), forget: () => { S.before = []; S.after = []; } }, {
    m: { get: () => S.m, enumerable: true }, info: { get: () => S.info, enumerable: true }, state: { get: () => S.state },
    canUndo: { get: () => S.before.length > 0 }, canRedo: { get: () => S.after.length > 0 }, dragging: { get: () => !!kept },
  });
}
