// A slide's notes and a deck's slides as the page writes them when someone else writes too (viewer/slides.js). Plain
// JavaScript, runs in Node (test/deck-orders.test.mjs) and in browsers.
//
// Notes go with notesBase: the hash of the notes as they were when the typing began. Refused because someone wrote
// them meanwhile, both are merged (notesAgain) and sent again on top of theirs; when they changed the same words, the
// typed ones win and the page says whose it replaced.
//
//   notesOp(id, base, mine)          -> the op
//   notesAgain(base, mine, theirs)   -> {notes, clash}: clash: theirs were replaced, words of theirs to say
//   unseenChange(shown, now)         -> what changed on a slide since the page showed it ({text, notes} each), or null

import { textHash } from "./board-source.js";
import { mergeText } from "./word-merge.js";

export const notesOp = (id, base, mine) => ({ op: "slide.update", slide: id, notes: mine, ...(base != null ? { notesBase: textHash(base) } : {}) });

export function notesAgain(base, mine, theirs) {
  const merged = mergeText(base ?? "", mine, theirs ?? "");
  return merged != null ? { notes: merged, clash: null } : { notes: mine, clash: theirs };
}

export function unseenChange(shown, now) {
  const out = [];
  if (shown?.text != null && now?.text != null && shown.text !== now.text) out.push("its words");
  if (shown?.notes != null && now?.notes != null && shown.notes !== now.notes) out.push("its notes");
  return out.length ? out.join(" and ") : null;
}
