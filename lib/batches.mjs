// OpenRender: batches of ops a page sends, each applied once. A page that gets no answer sends the same batch again
// with the same id (viewer/save-queue.js); when it was applied after all, it is answered without being applied again.
//
//   <artifact>/.batches.json    {sent, last, left, refused, doing?}: the ids applied, oldest first, so a restarted server knows them too
//                               sent: the last ones, whoever sent them
//                               last: the last one of each page, [[page, id]]. A page sends its next once this one is
//                               answered, so it is the only one of that page that can still come again
//                               left: the ones a closing page sent, or one from what an earlier visit kept. Their copy
//                               comes again on the person's next visit, maybe weeks and many edits later
//                               refused: the last ones that were refused, [[id, why]]. Their page told the person so, and
//                               a second copy of the request that comes late must not be applied after all
//                               doing: the one being applied, with how the files were before it ({id, kind, page, was}):
//                               a server that stopped halfway tells by them whether that edit is in

import fs from "./files.mjs";
import path from "node:path";
import { readIf, writeAtomic, writeLater } from "./atomic.mjs";
import { StoreError } from "./store.mjs";
import { partsOf } from "../viewer/save-queue.js";

const MAX_SENT = 400, MAX_PAGES = 1000, MAX_LEFT = 4000;
const SPLIT = " split";
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;
// The files every edit of a kind writes: each is put in place whole, so it is another file after.
const MAIN = ["project/canvas.json", "whiteboard.json", "project/deck.json", "project/sheet.json", "project/motion.json"], MAIN_DIR = "project/sheets";

export function openBatches({ rootOf }) {
  const fileOf = (id) => path.join(rootOf(id), ".batches.json");
  // Read from the folder every time, never remembered: the hosted site puts another copy of the folder in its place
  // when someone else saved first, and an id counts as applied only where its edit is.
  function idsOf(id) {
    const buf = readIf(fileOf(id));
    let was = null;
    try { was = JSON.parse(buf?.toString("utf8") || "null"); } catch {}
    const list = (l) => (Array.isArray(l) ? l : []);
    return { sent: new Set(list(was?.sent)), left: new Set(list(was?.left)), last: new Map(list(was?.last).filter(Array.isArray)), refused: new Map(list(was?.refused).filter(Array.isArray)), doing: was?.doing || null };
  }
  const textOf = ({ sent, last, left, refused, doing }) => JSON.stringify({ sent: [...sent], last: [...last], left: [...left], ...(refused.size ? { refused: [...refused] } : {}), ...(doing ? { doing } : {}) });
  function stampOf(id) {
    const root = rootOf(id), out = [];
    const add = (rel) => { try { const st = fs.statSync(path.join(root, rel), { bigint: true }); out.push(rel, st.ino, st.mtimeNs, st.size); } catch {} };
    MAIN.forEach(add);
    try { for (const f of fs.readdirSync(path.join(root, MAIN_DIR)).sort()) add(`${MAIN_DIR}/${f}`); } catch {}
    return out.join(":");
  }
  // The list with one more on it.
  function plus(ids, { id, kind, page, why = null }) {
    const next = { sent: new Set(ids.sent), left: new Set(ids.left), last: new Map(ids.last), refused: new Map(ids.refused), doing: null };
    if (why != null) next.refused.set(id, why); else next[kind].add(id);
    if (page) { next.last.delete(page); next.last.set(page, id); }
    const trim = (m, n) => { while (m.size > n) m.delete(m.keys().next().value); };
    trim(next.sent, MAX_SENT); trim(next.left, MAX_LEFT); trim(next.last, MAX_PAGES); trim(next.refused, MAX_SENT);
    return next;
  }
  // The list, with the edit a server stopped in the middle of: in when the files are others than before it.
  function settled(id) {
    const ids = idsOf(id);
    if (!ids.doing) return ids;
    const next = ids.doing.was !== stampOf(id) ? plus(ids, ids.doing) : { ...ids, doing: null };
    writeAtomic(fileOf(id), textOf(next), { sync: false });
    return next;
  }
  // apply() once per batch id; again() answers one that was applied before. Without an id it is always applied.
  // left: its sender kept a copy, which may come again much later. page: the sender.
  // Call it with the artifact's lock held. The list with the new id is written out before the edit is made and takes
  // its place after it: on a full disk neither happens.
  function once(id, batch, apply, again, { left = false, page = null } = {}) {
    const ids = settled(id);
    if (typeof batch !== "string" || !ID_RE.test(batch)) return apply();
    if (ids.left.has(batch + SPLIT)) throw new StoreError(400, "it was taken apart, its batches went by themselves");
    if (ids.refused.has(batch)) throw new StoreError(400, ids.refused.get(batch));
    const known = ids.left.has(batch) || ids.sent.has(batch) || [...ids.last.values()].includes(batch);
    const doing = { id: batch, kind: left ? "left" : "sent", page: typeof page === "string" ? page : null };
    if (known) {
      if (left && !ids.left.has(batch)) writeAtomic(fileOf(id), textOf(plus(ids, { ...doing, page: null })));
      return { ...again(), repeated: true };
    }
    const was = stampOf(id);
    writeAtomic(fileOf(id), textOf({ ...ids, doing: { ...doing, was } }), { sync: false });
    let list = null;
    try {
      list = writeLater(fileOf(id), textOf(plus(ids, doing)));
      const out = apply();
      list.place();
      return out;
    } catch (e) {
      // It went wrong after the edit was in the files (its version, its comments): it is saved all the same.
      if (list && stampOf(id) !== was) { console.error(e); list.place(); return { ...again(), repeated: true }; }
      list?.drop();
      const no = e.status < 500 && !e.data?.again;
      try { writeAtomic(fileOf(id), textOf(no ? plus(ids, { id: batch, why: String(e.message).slice(0, 300) }) : ids), { sync: false }); } catch {}
      throw e;
    }
  }
  // A batch that was refused, whose parts are applied by themselves: it stays refused when it comes again.
  const split = (id, batch) => { if (ID_RE.test(String(batch))) writeAtomic(fileOf(id), textOf(plus(settled(id), { id: batch + SPLIT, kind: "left" }))); };
  // Can an edit be saved here now? Throws what it would throw. The time makes it another file, so the hosted site saves it too.
  const check = (id) => writeAtomic(fileOf(id), JSON.stringify({ ...JSON.parse(textOf(settled(id))), checked: Date.now() }));
  // A request's batches: {ops, batch?, on?, left?, joined?}, or several in {batches: [{id, ops, on?, parts?}]} (a page that is
  // closing sends all it has). on: what the edit was made on (lib/sheets.mjs). else: the parts of one, for when it is
  // refused whole. joined: several go in it, and come by themselves when it is refused.
  const one = (b) => ({ batch: b?.id, ops: b?.ops, on: b?.on, left: true, ...(Array.isArray(b?.ops) && Array.isArray(b.parts) && b.parts.reduce((n, p) => n + (Number.isInteger(p?.n) && p.n >= 0 ? p.n : NaN), 0) === b.ops.length ? { else: partsOf({ ops: b.ops, on: b.on, parts: b.parts.filter(Boolean) }).map(one) } : {}) });
  const listOf = (body) => (Array.isArray(body.batches) ? body.batches.map(one) : [{ batch: body.batch, ops: body.ops, on: body.on, left: body.left === true, joined: body.joined === true }]);
  return { once, split, check, listOf };
}
