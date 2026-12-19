// OpenRender: batches of ops a page sends, each applied once. A page that gets no answer sends the same batch again
// with the same id (viewer/save-queue.js); when it was applied after all, it is answered without being applied again.
//
//   <artifact>/.batches.json    {sent, left}: the last ids applied, oldest first, so a restarted server knows them too.
//                               left: the ones a closing page sent. It kept a copy, which comes again on the person's
//                               next visit, maybe weeks and many edits later, so those are known for longer

import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "./sheet-files.mjs";
import { StoreError } from "./store.mjs";
import { partsOf } from "../viewer/save-queue.js";

const MAX_SENT = 400, MAX_LEFT = 4000;
const SPLIT = " split";
const ID_RE = /^[A-Za-z0-9_-]{6,64}$/;

export function openBatches({ rootOf }) {
  const seen = new Map();      // artifact id -> {sent, left}: Sets of batch ids
  const fileOf = (id) => path.join(rootOf(id), ".batches.json");
  function idsOf(id) {
    let s = seen.get(id);
    if (!s) {
      let was = null;
      try { was = JSON.parse(fs.readFileSync(fileOf(id), "utf8")); } catch {}
      const set = (list) => new Set(Array.isArray(list) ? list : []);
      seen.set(id, (s = { sent: set(was?.sent), left: set(was?.left) }));
    }
    return s;
  }
  // apply() once per batch id; again() answers one that was applied before. Without an id it is always applied.
  // left: a closing page sent it. Call it with the artifact's lock held.
  function once(id, batch, apply, again, left = false) {
    if (typeof batch !== "string" || !ID_RE.test(batch)) return apply();
    const ids = idsOf(id), known = ids.left.has(batch) || ids.sent.has(batch);
    if (ids.left.has(batch + SPLIT)) throw new StoreError(400, "it was taken apart, its batches went by themselves");
    const out = known ? { ...again(), repeated: true } : apply();
    if (!known || (left && !ids.left.has(batch))) note(id, left ? "left" : "sent", batch);
    return out;
  }
  function note(id, kind, batch) {
    const ids = idsOf(id), list = ids[kind];
    list.add(batch);
    while (list.size > (kind === "left" ? MAX_LEFT : MAX_SENT)) list.delete(list.values().next().value);
    try { writeAtomic(fileOf(id), JSON.stringify({ sent: [...ids.sent], left: [...ids.left] })); } catch { /* known until the server stops */ }
  }
  // A batch that was refused, whose parts are applied by themselves: it stays refused when it comes again.
  const split = (id, batch) => { if (ID_RE.test(String(batch))) note(id, "left", batch + SPLIT); };
  // A request's batches: {ops, batch?}, or several in {batches: [{id, ops, parts?}]} (a page that is closing sends all it
  // has). else: the parts of one, for when it is refused whole.
  const one = (b) => ({ batch: b?.id, ops: b?.ops, left: true, ...(Array.isArray(b?.ops) && Array.isArray(b.parts) ? { else: partsOf({ ops: b.ops, parts: b.parts.filter(Boolean) }).map(one) } : {}) });
  const listOf = (body) => (Array.isArray(body.batches) ? body.batches.map(one) : [{ batch: body.batch, ops: body.ops }]);
  return { once, split, listOf };
}
