// Put this back: one part of an older version of a doc (a paragraph, a list, a table, a picture) in today's doc, where it
// stood, as a sheet's Put these cells back. The page (doc-side.js) and the server for an agent (lib/docs.mjs putBack) both.
import { diffBlocks } from "./doc-edits.js";
import { pairBlocks } from "./doc-compare.js";
import { lcs } from "./doc-merge.js";
import { blockKey, readText, TEXT_TYPES } from "./doc-md.js";
import { isArt } from "./doc-art.js";

export const LIST = ["bullet", "number", "check"];
const copyOf = (b) => { const c = structuredClone(b); delete c.id; return c; };
export const kindSaid = (list) => (list.length > 1 && LIST.includes(list[0].type) ? "The list" : list[0].type === "table" ? "The table" : list[0].type === "image" ? "The picture" : isArt(list[0]) ? `The ${list[0].type}` : LIST.includes(list[0].type) ? "The line" : /^h[1-6]$/.test(list[0].type) ? "The heading" : "The paragraph");

// Where block b of an older version (its blocks V) goes in today's blocks T: over the line it became since, else after the
// line that came before it then (at the top when none did). A list item brings its whole list, the items not in today's
// doc. {list, at} or {list, overAt: the index in T}; null when it is there already.
export function putBackPlan(V, T, b) {
  const keys = new Set(T.map(blockKey));
  let k = V.indexOf(b), from = k, to = k;
  if (k < 0) { V = [b]; k = from = to = 0; }
  if (LIST.includes(b.type)) { while (from > 0 && LIST.includes(V[from - 1].type)) from--; while (to < V.length - 1 && LIST.includes(V[to + 1].type)) to++; }
  const part = V.slice(from, to + 1).filter((x) => !keys.has(blockKey(x)));
  if (!part.length) return null;
  const textOf = (x) => (Array.isArray(x.inl) && TEXT_TYPES.includes(x.type) && !isArt(x) ? readText(x.inl) : null);
  // Each block of the version that is in today's doc, the same or changed since: where it is today.
  const vt = new Map(lcs(V.map(blockKey), T.map(blockKey)));
  for (const o of pairBlocks(diffBlocks(V, T), textOf)) if (o.op === "chg") vt.set(V.indexOf(o.was), T.indexOf(o.block));
  if (part.length === 1 && vt.has(V.indexOf(part[0]))) return { list: [copyOf(part[0])], overAt: vt.get(V.indexOf(part[0])) };
  // After the nearest line before it that is still there; past the new lines that stand where the lines between were.
  const start = V.indexOf(part[0]);
  let vi = start - 1;
  while (vi >= 0 && !vt.has(vi)) vi--;
  const ti = vi >= 0 ? vt.get(vi) : -1, mapped = new Set(vt.values());
  let fresh = 0;
  while (ti + 1 + fresh < T.length && !mapped.has(ti + 1 + fresh)) fresh++;
  return { list: part.map(copyOf), at: ti + 1 + Math.min(start - 1 - vi, fresh) };
}
