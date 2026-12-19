// OpenRender docs: placeholders, the parts of a doc still to come. An agent lays a doc out with a [[pending: intent]]
// line where each part goes and fills them one by one; the person sees a quiet dashed box in their place and can take
// one away. Shared by the page, the server and the tests; no DOM. Nothing that leaves the doc has them (withoutPending).

import { intentText, readText } from "./doc-md.js";
import { EditError, norm, sectionOf } from "./doc-edits.js";

const isPending = (b) => b?.type === "pending";
const isHeading = (b) => /^h[1-6]$/.test(b?.type);

// The blocks as they leave the doc: an export, a copy, a card's picture.
export const withoutPending = (blocks) => blocks.filter((b) => !isPending(b));

// What is still to come, in reading order: [{index, intent, heading}], heading the words of the one it is under, or null.
export function pendingIn(blocks) {
  const out = [];
  blocks.forEach((b, index) => { if (isPending(b)) out.push({ index, intent: b.intent || "", heading: sectionOf(blocks, index) }); });
  return out;
}

const named = (list) => list.map((p) => `“${p.intent}”${p.heading ? ` (under “${p.heading}”)` : ""}`).join(", ");

// The one placeholder ref names: its whole intent, or else the start of exactly one (either case). under: the heading it is
// under, for telling apart some that say the same; of those under one heading, the first.
function findPending(blocks, ref, under = null) {
  const want = intentText(ref), here = (p) => norm(p.heading || "") === norm(under);
  let all = pendingIn(blocks);
  if (under != null && String(under).trim()) {
    if (!all.some(here)) throw new EditError(`no placeholder under “${under}”; ${all.length ? `still to come: ${named(all)}` : "nothing is still to come"}`);
    all = all.filter(here);
  }
  const same = all.filter((p) => p.intent === want);
  if (same.length === 1) return same[0];
  if (same.length && same.every((p) => norm(p.heading || "") === norm(same[0].heading || ""))) return same[0];
  const hits = same.length ? same : want ? all.filter((p) => p.intent.toLowerCase().startsWith(want.toLowerCase())) : [];
  if (hits.length === 1) return hits[0];
  if (hits.length) {
    throw new EditError(`${hits.length} placeholders ${same.length ? "say" : "start with"} “${want}”: ${named(hits)}; ${hits.some((p) => p.intent !== hits[0].intent) ? "give more of the one you mean, or its heading" : "say which"} with under, e.g. {fill: ${JSON.stringify(want)}, under: ${JSON.stringify(hits[0].heading || hits[1].heading)}, markdown}`);
  }
  if (!want) throw new EditError(`fill is the placeholder's intent, or the start of it; ${all.length ? `still to come: ${named(all)}` : "this tab has no placeholders"}`);
  throw new EditError(`no placeholder “${want}” here any more (the user may have removed it, so leave that part out unless they ask for it); ${all.length ? `still to come: ${named(all)}` : "nothing else is still to come"}`);
}

// blocks with the placeholder ref (and under) names replaced by neu; every other block is the same object, so its text is kept as it
// was. Throws EditError when there is no such placeholder, or more than one.
export function fillPending(blocks, ref, neu, under = null) {
  const { index } = findPending(blocks, ref, under);
  const depth = blocks[index].indent || 0;
  // New text that starts with the heading the placeholder is under doesn't repeat it.
  const head = isHeading(neu[0]) ? sectionOf(blocks, index) : null;
  if (head && norm(head) === norm(readText(neu[0].inl))) neu = neu.slice(1);
  // Inside a toggle the new blocks are inside it too.
  if (depth) neu = neu.map((b) => ({ ...b, indent: (b.indent || 0) + depth, raw: null }));
  return [...blocks.slice(0, index), ...neu, ...blocks.slice(index + 1)];
}
