// What changed in an animation from one version to the next, in a few words. No dependencies.

import { changesIn } from "../viewer/motion-ops.js";
import { readMotionText } from "./motion-files.mjs";

const cache = new Map();
const NOUN = { scene: "scene", el: "element", caption: "caption", sound: "sound" };
// key: the two texts' hashes; worked out once for each pair.
export function motionChanges(before, after, key) {
  if (before == null) return "First version";
  if (cache.has(key)) return cache.get(key);
  let said = "";
  try {
    const n = new Map();
    for (const c of changesIn(readMotionText(before).motion, readMotionText(after || "").motion)) {
      const k = c.kind === "order" ? "order|changed" : c.kind === "doc" ? "look|changed" : `${NOUN[c.kind]}|${c.kind === "el" && c.what === "changed" && c.fields.length === 1 && c.fields[0] === "text" ? "reworded" : c.kind === "scene" && c.fields.length === 1 && c.fields[0] === "length" ? "retimed" : c.what}`;
      n.set(k, (n.get(k) || 0) + 1);
    }
    said = [...n].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => { const [noun, what] = k.split("|"); return noun === "order" ? "order changed" : noun === "look" ? "size, colours or type changed" : `${c} ${noun}${c === 1 ? "" : "s"} ${what}`; }).join(" · ");
  } catch {}
  if (cache.size > 2000) cache.clear();
  cache.set(key, said);
  return said;
}
