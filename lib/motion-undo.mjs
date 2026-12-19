// An agent's change to an animation, taken back thing by thing: scenes, elements, their fields and keys, captions and
// sounds. Called by lib/undo-files.mjs, which has the rules; the merge itself is viewer/motion-ops.js.

import { normalize, mergeMotion, changesIn, writeMotion, nameOf } from "../viewer/motion-ops.js";
import { readMotionText } from "./motion-files.mjs";

const FILE = "project/motion.json";
const NOUN = { scene: "scene", el: "element", caption: "caption", sound: "sound", doc: "setting" };
const read = (b) => { if (b == null) return normalize(null); const r = readMotionText(b.toString("utf8")); return r.broken ? null : r.motion; };
const quote = (t) => `“${String(t).replace(/\s+/g, " ").trim().slice(0, 40)}”`;

function labelOf(m, kind, id) {
  if (kind === "doc") return "the animation's settings";
  if (kind === "scene") { const s = m.scenes.find((x) => x.id === id); return `the scene ${quote(s?.name || id)}`; }
  if (kind === "caption") return `the caption ${quote(m.captions.find((c) => c.id === id)?.text || id)}`;
  if (kind === "sound") return `the sound ${quote(m.sounds.find((c) => c.id === id)?.name || id)}`;
  for (const l of [m.under || [], ...m.scenes.map((s) => s.elements), m.over || []]) { const e = l.find((x) => x.id === id); if (e) return quote(nameOf(e)); }
  return id;
}

export function motionBack(files, disk, ask) {
  const f = files[FILE];
  if (!f) return true;
  const C = read(disk.get(FILE)), W = read(f.was), N = read(f.now);
  if (!C || !W || !N) return false;
  const out = mergeMotion(C, N, W, (path, v) => {
    const [kind, id, ...rest] = path.split("/"), k = kind === "place" ? "el" : kind, in3 = [C, N, W].map((m) => labelOf(m, k, id)), label = in3.find((l) => l !== id) || id;
    const field = kind === "place" ? "its scene" : rest[0] === "keys" ? `${rest[1] ?? "its"} ${rest[2] ? `key at ${rest[2].slice(1)} s` : "keys"}` : rest.join(" ");
    return ask({ where: path, label: field ? `${label}: ${field}` : label, was: v.to ?? null, now: v.from ?? null, cur: v.cur ?? null, ...(v.cur === undefined ? { gone: true } : {}) }) === "undo" ? "to" : "cur";
  }, { held: true });
  const text = writeMotion(normalize(out));
  if (text !== writeMotion(C)) disk.set(FILE, Buffer.from(text));
  return true;
}

// What a change touched: one place for each scene, element, caption and sound.
export function motionPlaces(files, out) {
  const f = files[FILE];
  if (!f) return;
  const W = read(f.was) || normalize(null), N = read(f.now) || normalize(null);
  for (const c of changesIn(W, N)) {
    if (c.kind === "order") { if (!out.some((p) => p.key === `o:${c.id}`)) out.push({ key: `o:${c.id}`, what: "changed", noun: "order", label: c.id === "scenes" ? "The order of the scenes" : "The order of the elements", ...(c.id === "scenes" ? {} : { scene: c.id }), before: null, after: null }); continue; }
    const say = (m) => { if (c.kind === "doc") return JSON.stringify(Object.fromEntries(c.fields.map((k) => [k, m[k] ?? null]))); const l = c.kind === "scene" ? m.scenes : c.kind === "el" ? [m.under || [], ...m.scenes.map((s) => s.elements), m.over || []].flat() : m[`${c.kind}s`], x = l.find((y) => y.id === c.id); if (!x) return null; const { elements, ...rest } = x; return c.fields.length ? JSON.stringify(Object.fromEntries(c.fields.map((k) => [k, rest[k] ?? null]))) : JSON.stringify(rest).slice(0, 2000); };
    const label = labelOf(c.what === "removed" ? W : N, c.kind, c.id);
    out.push({ key: `i:${c.id}`, item: c.id, what: c.what, noun: NOUN[c.kind], label: label.replace(/^the (scene|caption|sound) /, (_, k) => `${k[0].toUpperCase()}${k.slice(1)} `).replace(/^the a/, "The a"), ...(c.kind === "el" ? { scene: c.place } : c.kind === "scene" ? { scene: c.id } : {}), before: say(W), after: say(N) });
  }
}

// The file with the things in keys as they were before the change: one part of it taken back on its own.
export function motionBetween(f, keys) {
  const W = read(f.was), N = read(f.now);
  if (!W || !N) return null;
  const ids = new Set([...keys].filter((k) => k.startsWith("i:")).map((k) => k.slice(2)));
  if (!ids.size) return null;
  // The change again from the start, without what those things got.
  const out = mergeMotion(W, W, N), part = changesIn(W, out).filter((c) => ids.has(c.id));
  if (!part.length) return null;
  const only = mergeMotion(N, N, W), pick = normalize(N);
  const take = (from, kind, id) => (kind === "scene" ? from.scenes : kind === "el" ? null : kind === "doc" ? null : from[`${kind}s`])?.find((x) => x.id === id);
  for (const c of part) {
    if (c.kind === "doc") for (const k of c.fields) { if (only[k] === undefined) delete pick[k]; else pick[k] = only[k]; }
    else if (c.kind === "el") {
      const lists = (m) => [["under", (m.under ||= [])], ...m.scenes.map((s) => [s.id, s.elements]), ["over", (m.over ||= [])]], there = (m) => { for (const [p, l] of lists(m)) { const i = l.findIndex((x) => x.id === c.id); if (i >= 0) return { p, l, i }; } return null; };
      const old = there(W), now = there(pick);
      if (now) now.l.splice(now.i, 1);
      if (old) { const to = lists(pick).find(([p]) => p === old.p)?.[1]; to?.splice(now && now.p === old.p ? now.i : Math.min(old.i, to.length), 0, old.l[old.i]); }
    } else {
      const list = c.kind === "scene" ? pick.scenes : pick[`${c.kind}s`], was = take(W, c.kind, c.id), i = list.findIndex((x) => x.id === c.id);
      if (was && i >= 0) list[i] = c.kind === "scene" ? { ...was, elements: list[i].elements } : was;
      else if (was) list.splice(Math.min((c.kind === "scene" ? W.scenes : W[`${c.kind}s`]).indexOf(was), list.length), 0, was);
      else if (i >= 0) list.splice(i, 1);
    }
  }
  return Buffer.from(writeMotion(normalize(pick)));
}
