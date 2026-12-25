// OpenRender docs: Undo and Redo of one tab. No DOM.
//
// A step is what one person did, kept as the text right before it and right after it. Undo takes the difference back
// out of the text as it is now (revert in doc-merge.js), so what an agent or another window wrote since stays, and a
// step they wrote over is passed by. What comes in from elsewhere is told to absorb(), so it never becomes part of a
// step; one that comes in the middle of a step (while typing) cuts it in parts that still undo as one.
//
// A text is {blocks, sel}. Copies of blocks are shared between texts while a block doesn't change, so a step costs what
// it changed.

import { cloneBlock, sameBlock, revert } from "./doc-merge.js";
import { plainOf, plainRuns } from "./doc-md.js";
import { mapOffset } from "./doc-edits.js";

const size = (b) => 200 + plainOf(b).length + (b.raw?.length || 0);

// How often each word is in these blocks, added to bag (or taken off it).
function count(blocks, bag = new Map(), by = 1) { for (const b of blocks) for (const w of plainOf(b).match(/[\p{L}\p{N}]+/gu) || []) bag.set(w, (bag.get(w) || 0) + by); return bag; }
const apart = (a, b) => { const had = new Set(b); return a.filter((x) => !had.has(x)); };
// Whether most of the words a step put in are still there after it was taken back (now: before that): someone moved them
// to other lines or wrote those lines anew, and what they wrote isn't picked apart.
function wordsStay(step, now, blocks) {
  const put = new Map(), gone = count(apart(blocks, now), count(apart(now, blocks)), -1);
  for (const { before: a, after: b } of step.parts) count(apart(a.blocks, b.blocks), count(apart(b.blocks, a.blocks), put), -1);
  const mine = [...put].filter(([, n]) => n > 0), all = mine.reduce((s, [, n]) => s + n, 0);
  if (all < 2 || mine.every(([w, n]) => (gone.get(w) || 0) >= n)) return false;
  const was = count(step.parts[0].before.blocks), is = count(blocks);
  const stay = mine.reduce((s, [w, n]) => s + Math.max(0, Math.min(n - (gone.get(w) || 0), (is.get(w) || 0) - (was.get(w) || 0))), 0);
  return stay > 1 && stay * 2 >= all;
}

export function createHistory({ steps = 200, chars = 2e7 } = {}) {
  const undo = [], redo = [];          // steps {parts: [{before, after}], cost}; the last one's end may still be open
  let mark = null;                     // the text where the next step starts
  let typing = false;                  // a step that typing goes on in
  let shared = new Map();
  let stayed = false;                  // the last Undo left words of the step where they are

  // The text as it is now, kept.
  function capture(blocks, sel = null) {
    const next = new Map();
    const copy = blocks.map((b) => { const had = shared.get(b.id), c = had && sameBlock(had, b) ? had : cloneBlock(b); next.set(b.id, c); return c; });
    shared = next;
    return { blocks: copy, sel };
  }
  // The open step ends where the text is now.
  function seal(now) {
    const s = undo[undo.length - 1], p = s?.parts[s.parts.length - 1];
    if (!p || p.after || !now) return;
    p.after = now;
    const had = new Set(p.before.blocks);
    s.cost = (s.cost || 0) + p.before.blocks.length * 8 + now.blocks.reduce((n, b) => n + (had.has(b) ? 0 : size(b)), 0);
    if (p.before.blocks.length === now.blocks.length && now.blocks.every((b, i) => b === p.before.blocks[i]) && s.parts.length > 1) s.parts.pop();
    let sum = 0;
    for (let i = undo.length - 1; i >= 0; i--) { sum += undo[i].cost || 0; if (sum > chars && i < undo.length - 1) { undo.splice(0, i + 1); break; } }
  }
  function take(from, to, now) {
    typing = false;
    stayed = false;
    seal(now);
    for (let s; (s = from.pop());) {
      let blocks = now.blocks;
      for (let i = s.parts.length - 1; i >= 0; i--) blocks = revert(s.parts[i].before.blocks, s.parts[i].after.blocks, blocks).blocks;
      stayed ||= from === undo && wordsStay(s, now.blocks, blocks);
      if (blocks.length === now.blocks.length && blocks.every((b, i) => b === now.blocks[i])) continue;          // nothing of it left
      return { blocks, sel: place(s.parts[0].before, blocks, now), done(after) { to.push({ parts: [{ before: now, after }] }); mark = after; } };
    }
    return null;
  }
  // The caret as it was before the step, by the same words; where its line is gone, the first line that changed.
  function place(was, blocks, now) {
    const at = (p) => {
      const b = p && blocks.find((x) => x.id === p.bid);
      if (!b) return null;
      const old = was.blocks.find((x) => x.id === p.bid);
      if (!old || old === b) return { ...p };
      if (p.cell) {
        const cell = (x) => { const r = x.rows?.[p.cell[0]]?.[p.cell[1]]; return r ? plainRuns(r) : null; };
        const a = cell(old), c = cell(b);
        return c == null ? { bid: p.bid, off: 0, cell: b.rows ? [0, 0] : null } : { bid: p.bid, off: a == null ? 0 : mapOffset(a, c, p.off), cell: p.cell };
      }
      return { bid: p.bid, off: mapOffset(plainOf(old), plainOf(b), p.off), cell: b.rows ? [0, 0] : null };
    };
    const a = at(was.sel?.a), f = at(was.sel?.f);
    if (a) return { a, f: f || a };
    const had = new Set(now.blocks), b = blocks.find((x) => !had.has(x)) || null;
    return b && { a: { bid: b.id, off: b.rows ? 0 : plainOf(b).length, cell: b.rows ? [0, 0] : null } };
  }

  return {
    capture,
    get canUndo() { return undo.length > 0; }, get canRedo() { return redo.length > 0; }, get depth() { return undo.length; },
    get last() { return undo[undo.length - 1] || null; },      // the step an Undo now takes back
    get typing() { return typing; }, get stayed() { return stayed; },
    // A change is about to be made (now: the text as it is, sel: where the caret is). While typing, it is the same step.
    begin(now, sel) {
      if (typing) return;
      mark ||= now();
      seal(mark);
      undo.push({ parts: [{ before: sel ? { ...mark, sel } : mark, after: null }] });
      if (undo.length > steps) undo.shift();
      redo.length = 0;
      typing = true;
    },
    // The change is made, or typing paused: the next one is a step of its own.
    settle(now) { typing = false; mark = now; },
    // `from` became `to` by something that isn't this person's to undo.
    absorb(from, to) {
      const s = undo[undo.length - 1];
      if (s && !s.parts[s.parts.length - 1].after) { seal(from); s.parts.push({ before: to, after: null }); }
      mark = to;
    },
    // What the text becomes, or null when there is nothing to take back: {blocks, sel, done(text)}.
    undo: (now) => take(undo, redo, now),
    redo: (now) => take(redo, undo, now),
    // Another tab is shown: what is open ends here. (It goes on from absorb, when this one is shown again.)
    leave(now) { typing = false; seal(now); mark = now; },
  };
}
