// OpenRender motion: what a person does on the page, as ops (motion-ops.js). Pure: no page, no clock, so it is tested in
// Node. m: the animation, as it is now.

import { isNum, timeOf, spanOf, keyed, stateOf, placed, layoutOf, KEYABLE, DEFAULT_SIZE } from "./motion-time.js";
import { findEl, placeOf, lists, MAX_SECONDS } from "./motion-ops.js";

const r3 = (v) => Math.round(v * 1000) / 1000;
const clone = (v) => JSON.parse(JSON.stringify(v));

// An id nobody has: the word, or the word and a number.
export function freshId(m, word, also = new Set()) {
  const taken = new Set([...m.scenes.map((s) => s.id), ...m.captions.map((c) => c.id), ...m.sounds.map((s) => s.id), "under", "over", ...also]);
  for (const [list] of lists(m)) for (const e of list) taken.add(e.id);
  const w = String(word || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 40) || "item";
  for (let n = 1; ; n++) { const id = n === 1 ? w : `${w.replace(/-\d+$/, "")}-${n}`; if (!taken.has(id)) return id; }
}
export const snapFrame = (t, fps) => r3(Math.round(t * fps) / fps);

// ---------- a property set by hand: where it has keys, at the time shown; else its plain value

export function setProps(m, id, props, lt) {
  const { el } = findEl(m, id), ops = [], set = {};
  for (const [p, v] of Object.entries(props)) {
    if (el.keys?.[p]?.length && v != null) ops.push({ op: "key.set", el: id, prop: p, t: Math.max(0, snapFrame(lt, m.fps)), value: typeof v === "number" ? r3(v) : v });
    else set[p] = typeof v === "number" ? r3(v) : v;
  }
  if (Object.keys(set).length) ops.unshift({ op: "el.set", el: id, set });
  return ops;
}
// Moved by hand: a key at the time shown moves alone, else everything it does moves along.
export function moveOps(m, id, dx, dy, lt) {
  const { el, place } = findEl(m, id), s = placeOf(m, place), ops = [], by = {};
  for (const [p, d] of [["x", dx], ["y", dy]]) {
    if (!d) continue;
    const at = el.keys?.[p]?.find((k) => Math.abs(timeOf(k[0], s) - lt) < 0.5 / m.fps);
    if (at && el.keys[p].length > 1) ops.push({ op: "key.set", el: id, prop: p, t: at[0], value: r3(at[1] + d) }); else by[p] = r3(d);
  }
  if (Object.keys(by).length) ops.push({ op: "el.shift", el: id, ...by });
  return ops;
}
// A key put in or taken out at lt. The value it has there stays what it is.
export function toggleKey(m, id, prop, lt) {
  const { el, place } = findEl(m, id), s = placeOf(m, place), t = Math.max(0, snapFrame(lt, m.fps)), ks = el.keys?.[prop];
  const there = ks?.find((k) => Math.abs(timeOf(k[0], s) - t) < 0.5 / m.fps);
  if (there) {
    const ops = [{ op: "key.remove", el: id, prop, t: there[0] }];
    // The last one gone: what it said stays as the plain value.
    if (ks.length === 1) ops.push({ op: "el.set", el: id, set: { [prop]: there[1] } });
    return ops;
  }
  const v = valueAt(m, id, prop, lt);
  return v == null ? [] : [{ op: "key.set", el: id, prop, t, value: typeof v === "number" ? r3(v) : v }];
}
export function valueAt(m, id, prop, lt) {
  const { el, place } = findEl(m, id), s = placeOf(m, place);
  if (el.keys?.[prop]?.length) return keyed(el.keys[prop], lt, s);
  if (el[prop] !== undefined) return el[prop];
  const sp = spanOf(el, { scene: s }), st = stateOf({ ...el, loop: undefined }, Math.min(Math.max(lt, sp.from), Math.max(sp.from, sp.to - 1e-3)), { scene: s, W: m.size[0], H: m.size[1] });
  return st?.[prop] ?? { size: DEFAULT_SIZE, color: "var(--ink)", fill: "var(--accent)" }[prop] ?? null;
}
export const canKey = (el, prop) => KEYABLE.includes(prop);

// ---------- new things

// What a new element starts as: in the middle, arriving softly, from the time shown on.
// `at` is a point on the frame (where a picture was dropped); it is the middle unless given.
export function newElement(m, kind, { lt = 0, media = null, at = null } = {}) {
  const [W, H] = m.size, unit = Math.min(W, H), soft = { type: "fade" }, from = lt > 0.05 ? { from: snapFrame(lt, m.fps) } : {};
  const id = freshId(m, kind === "rect" || kind === "ellipse" || kind === "line" ? { rect: "box", ellipse: "circle", line: "line" }[kind] : media?.name || kind);
  if (kind === "text") return { id, type: "text", text: "Your words", x: W / 2, y: H / 2, size: Math.round(unit * 0.11), weight: 700, font: "heading", color: "var(--ink)", w: Math.round(W * 0.8), ...from, in: { type: "slide", by: "word" } };
  if (kind === "rect") return { id, type: "shape", shape: "rect", x: W / 2, y: H / 2, w: Math.round(unit * 0.4), h: Math.round(unit * 0.25), radius: Math.round(unit * 0.02), fill: "var(--accent)", ...from, in: { type: "pop" } };
  if (kind === "ellipse") return { id, type: "shape", shape: "ellipse", x: W / 2, y: H / 2, w: Math.round(unit * 0.3), h: Math.round(unit * 0.3), fill: "var(--accent)", ...from, in: { type: "pop" } };
  if (kind === "line") return { id, type: "shape", shape: "line", x: W / 2, y: H / 2, w: Math.round(W * 0.4), stroke: "var(--accent)", strokeWidth: Math.max(4, Math.round(unit * 0.008)), ...from, in: { type: "draw" } };
  const k = Math.min(1, (W * 0.8) / media.w, (H * 0.8) / media.h), w = Math.round(media.w * k), h = Math.round(media.h * k);
  const within = (v, size, half) => Math.round(Math.min(size - half, Math.max(half, v)));
  const x = at ? within(at.x, W, w / 2) : W / 2, y = at ? within(at.y, H, h / 2) : H / 2;
  return { id, type: kind, src: media.src, x, y, w, h, ...from, ...(kind === "video" ? {} : { in: soft }), ...(media.alt ? { alt: media.alt } : {}) };
}

// The things in a scene under new ids; what names another one there names the new one.
function copied(m, list) {
  const ids = new Map(), also = new Set();
  for (const e of list) { const id = freshId(m, e.id, also); ids.set(e.id, id); also.add(id); }
  return { ids, list: list.map((e) => { const x = clone(e); x.id = ids.get(e.id); for (const k of ["parent", "clip"]) if (ids.has(x[k])) x[k] = ids.get(x[k]); return x; }) };
}
export function duplicateScene(m, id) {
  const i = m.scenes.findIndex((s) => s.id === id), s = m.scenes[i], next = freshId(m, s.id), ops = [];
  ops.push({ op: "scene.add", at: i + 1, scene: { ...clone(s), id: next, ...(s.name ? { name: `${s.name} copy`.slice(0, 120) } : {}), elements: copied(m, s.elements).list } });
  const also = new Set([next]);
  for (const c of m.captions) if (c.scene === id) { const n = freshId(m, c.id, also); also.add(n); ops.push({ op: "caption.add", caption: { ...c, id: n, scene: next } }); }
  return { id: next, ops };
}
export function duplicateElement(m, id) {
  const { el, list, place, at } = findEl(m, id), gone = new Set([id]);
  for (let n = -1; n !== gone.size;) { n = gone.size; for (const e of list) if (gone.has(e.parent)) gone.add(e.id); }
  const { ids, list: next } = copied(m, list.filter((e) => gone.has(e.id))), d = Math.round(Math.min(...m.size) * 0.03);
  const ops = next.map((e, i) => ({ op: "el.add", scene: place, el: e, at: at + gone.size + i }));
  if (el.parent == null) ops.push({ op: "el.shift", el: ids.get(id), x: d, y: d });
  return { id: ids.get(id), ops };
}

// A caption or a sound again, under a new id, from at on (seconds from the start of the whole; where there is room
// before the end). What it hangs on, a scene, is the one it lands in.
export function againSpan(m, kind, x, at, L, lasts = null) {
  const id = freshId(m, x.id), copy = { ...clone(x), id }, key = kind === "caption" ? "from" : "at", long = kind === "caption" ? x.to - x.from : x.length ?? lasts ?? 0, t = snapFrame(Math.max(0, Math.min(at, L.total - Math.min(long || 0.5, L.total))), m.fps);
  if (x.scene != null) { const s = L.scenes.find((y) => t >= y.start - 1e-6 && t < y.start + y.length - 1e-6) || L.scenes.at(-1); copy.scene = s.scene.id; copy[key] = r3(t - s.start); } else copy[key] = t;
  // A caption stops where the next one begins, when it can still be read.
  if (kind === "caption") { const next = Math.min(...m.captions.map((c) => placed(c, L) ?? Infinity).filter((v) => v > t + 0.5)); copy.to = r3(copy.from + Math.min(long, next - t)); }
  return { id, ops: [{ op: `${kind}.add`, [kind]: copy }] };
}
// Cut in two at t: a sound goes on where it was, a caption's words are shared out by how long each half stands. null
// when t isn't inside it.
export function splitSpan(m, kind, x, t, L, lasts = null) {
  const from = placed(x, L, kind === "caption" ? "from" : "at") ?? 0, long = kind === "caption" ? x.to - x.from : Math.min(x.length ?? (x.loop ? Infinity : (lasts ?? Infinity) - (x.start ?? 0)), L.total - from), into = r3(snapFrame(t, m.fps) - from), id = freshId(m, x.id);
  if (into < 0.05 || long - into < 0.05) return null;
  if (kind === "caption") {
    const words = x.text.split(/(\s+)/), all = x.text.length;
    let n = 0, cut = 0, best = Infinity;
    words.forEach((w, i) => { n += w.length; const off = Math.abs(n / all - into / long); if (i % 2 === 0 && i < words.length - 1 && off < best) { best = off; cut = i + 1; } });
    const a = cut ? words.slice(0, cut).join("").trim() : x.text, b = cut ? words.slice(cut).join("").trim() : x.text;
    return { id, ops: [{ op: "caption.set", caption: x.id, set: { to: r3(x.from + into), text: a } }, { op: "caption.add", caption: { ...clone(x), id, from: r3(x.from + into), text: b } }] };
  }
  const next = { ...clone(x), id, at: r3((x.at ?? 0) + into), start: r3((x.start ?? 0) + into), ...(x.length != null ? { length: r3(x.length - into) } : {}) };
  if (x.loop && lasts) next.start = r3(next.start % lasts);
  delete next.fadeIn;
  return { id, ops: [{ op: "sound.set", sound: x.id, set: { length: into, ...(x.fadeOut ? { fadeOut: null } : {}) } }, { op: "sound.add", sound: next }] };
}

// A thing copied (⌘C) with what it holds: the things as they are, the copied one first, for pasteElements.
export function copyElements(m, id) {
  const { list } = findEl(m, id), gone = new Set([id]);
  for (let n = -1; n !== gone.size;) { n = gone.size; for (const e of list) if (gone.has(e.parent)) gone.add(e.id); }
  const items = list.filter((e) => gone.has(e.id)).map((e) => clone(e)).sort((a, b) => (b.id === id) - (a.id === id));
  delete items[0].parent;      // what it was in isn't copied
  return { root: id, items };
}
// Pasted (⌘V) into a scene (or over, under): new ids, on top; a little down and right where the copied one still is.
export function pasteElements(m, { root, items }, place) {
  const { ids, list } = copied(m, items), d = Math.round(Math.min(...m.size) * 0.03);
  const ops = list.map((e) => ({ op: "el.add", scene: place, el: e }));
  if (findEl(m, root)?.place === place) ops.push({ op: "el.shift", el: ids.get(root), x: d, y: d });
  return { id: ids.get(root), ops };
}

// A scene cut in two at lt. What runs across the cut runs on in the second one as if nothing happened.
export function splitScene(m, id, lt) {
  const i = m.scenes.findIndex((s) => s.id === id), s = m.scenes[i], place = placeOf(m, id), t = snapFrame(lt, m.fps);
  if (t < 0.1 || s.length - t < 0.1) return null;
  const next = freshId(m, s.id), num = (v) => (isNum(v) ? v : r3(timeOf(v, place)));
  const flat = (e) => { for (const k of ["from", "to"]) if (e[k] !== undefined) e[k] = num(e[k]); for (const p in e.keys || {}) for (const k of e.keys[p]) k[0] = num(k[0]); return e; };
  const first = { ...clone(s), length: t }, second = clone(s);
  // Its transition into the scene after it was the second half's; the first half's way in stays.
  second.id = next;
  delete second.transition;
  if (s.name) second.name = `${s.name} 2`.slice(0, 120);
  first.elements = first.elements.map(flat).filter((e) => (e.from ?? 0) < t - 1e-6).map((e) => { const to = e.to ?? Infinity; if (to > t) { delete e.to; delete e.out; } return e; });
  const kept = new Set(first.elements.map((e) => e.id));
  for (const e of first.elements) for (const k of ["parent", "clip"]) if (e[k] != null && !kept.has(e[k])) delete e[k];
  if (first.camera) flat(first.camera);
  if (second.camera) flat(second.camera);
  second.elements = copied(m, second.elements.map(flat)).list;
  const ops = [{ op: "scene.put", scene: first }, { op: "scene.add", at: i + 1, scene: second }, { op: "scene.trim", scene: next, edge: "start", by: t }];
  for (const c of m.captions) if (c.scene === id && c.from >= t - 1e-6) ops.push({ op: "caption.set", caption: c.id, set: { scene: next, from: r3(c.from - t), to: r3(c.to - t) } });
  for (const x of m.sounds) if (x.scene === id && (x.at ?? 0) >= t - 1e-6) ops.push({ op: "sound.set", sound: x.id, set: { scene: next, at: r3((x.at ?? 0) - t) } });
  return { id: next, ops };
}

// Captions read from a file in place of the ones there are.
export function captionOps(m, list) {
  const also = new Set(), ops = m.captions.map((c) => ({ op: "caption.remove", caption: c.id })), rest = { ...m, captions: [] };
  for (const c of list) { const id = freshId(rest, "c1", also); also.add(id); ops.push({ op: "caption.add", caption: { id, ...c } }); }
  return ops;
}

// All captions as they are now in the card (motion-captions.js): list: [{id?, from, to, text}] on the clock of the whole. What a
// caption hangs on, its scene, stays with it; one that stays as it was isn't touched.
export function saidOps(m, list, L) {
  const also = new Set(), held = new Set(list.map((c) => c.id).filter(Boolean)), ops = m.captions.filter((c) => !held.has(c.id)).map((c) => ({ op: "caption.remove", caption: c.id }));
  for (const c of list) {
    const was = c.id && m.captions.find((x) => x.id === c.id);
    if (!was) { const id = freshId(m, "c1", also); also.add(id); ops.push({ op: "caption.add", caption: { id, from: c.from, to: c.to, text: c.text } }); continue; }
    const by = (placed(was, L) ?? 0) - was.from, set = { ...(was.text !== c.text ? { text: c.text } : {}), ...(Math.abs(c.from - by - was.from) > 5e-3 ? { from: r3(c.from - by) } : {}), ...(Math.abs(c.to - by - was.to) > 5e-3 ? { to: r3(c.to - by) } : {}) };
    if (Object.keys(set).length) ops.push({ op: "caption.set", caption: was.id, set });
  }
  return ops;
}

// ---------- the timeline

// What a drag there does. d: {what, id, edge?, prop?, t?, props?}, by: seconds moved, already on a frame.
export function dragOps(m, d, by, { alt = false } = {}) {
  by = r3(by);
  if (!by) return [];
  if (d.what === "scene") {
    const s = m.scenes.find((x) => x.id === d.id);
    if (!s) return [];
    if (d.edge === "end") { const len = Math.min(MAX_SECONDS, Math.max(0.2, r3(s.length + by))); return alt ? [{ op: "scene.stretch", scene: s.id, length: len }] : [{ op: "scene.trim", scene: s.id, edge: "end", by: r3(s.length - len) }]; }
    const cut = Math.min(by, r3(s.length - 0.2));
    return alt ? [{ op: "scene.stretch", scene: s.id, length: r3(s.length - cut) }] : [{ op: "scene.trim", scene: s.id, edge: "start", by: cut }];
  }
  if (d.what === "el") {
    const at = findEl(m, d.id);
    if (!at) return [];
    const s = placeOf(m, at.place), sp = spanOf(at.el, { scene: s });
    if (!d.edge) return [{ op: "el.shift", el: d.id, by: Math.max(by, r3(-Math.max(0, sp.from))) }];
    if (d.edge === "start") { const t = Math.min(Math.max(0, r3(sp.from + by)), r3(sp.leave - 0.1)); return [{ op: "el.set", el: d.id, set: { from: t || null } }]; }
    const t = Math.max(r3(sp.leave + by), r3(sp.from + 0.1));
    return [{ op: "el.set", el: d.id, set: { to: t >= s.length - 1e-6 ? null : t } }];
  }
  if (d.what === "key") {
    const at = d.camera ? { place: d.id, el: m.scenes.find((s) => s.id === d.id)?.camera } : findEl(m, d.id);
    if (!at?.el) return [];
    const s = placeOf(m, at.place), ops = [];
    for (const p of d.props) {
      const k = at.el.keys?.[p]?.find((x) => Math.abs(timeOf(x[0], s) - d.t) < 0.5 / m.fps);
      if (k) ops.push({ op: "key.move", ...(d.camera ? { scene: d.id } : { el: d.id }), prop: p, t: k[0], to: Math.min(Math.max(0, r3(timeOf(k[0], s) + by)), r3(s.tail)) });
    }
    return ops;
  }
  if (d.what === "caption") {
    const c = m.captions.find((x) => x.id === d.id);
    if (!c) return [];
    if (d.edge === "start") return [{ op: "caption.set", caption: c.id, set: { from: Math.min(Math.max(0, r3(c.from + by)), r3(c.to - 0.1)) } }];
    if (d.edge === "end") return [{ op: "caption.set", caption: c.id, set: { to: Math.max(r3(c.to + by), r3(c.from + 0.1)) } }];
    const move = Math.max(by, -c.from);
    return [{ op: "caption.set", caption: c.id, set: { from: r3(c.from + move), to: r3(c.to + move) } }];
  }
  if (d.what === "sound") {
    const x = m.sounds.find((y) => y.id === d.id), at = x?.at ?? 0;
    if (!x) return [];
    if (d.edge === "end") return [{ op: "sound.set", sound: x.id, set: { length: Math.max(0.1, r3(d.length + by)) } }];
    if (d.edge === "start") { const k = Math.min(Math.max(by, -at, -(x.start ?? 0)), r3(d.length - 0.1)); return [{ op: "sound.set", sound: x.id, set: { at: r3(at + k), start: r3((x.start ?? 0) + k), ...(x.length != null ? { length: r3(x.length - k) } : {}) } }]; }
    return [{ op: "sound.set", sound: x.id, set: { at: Math.max(0, r3(at + by)) } }];
  }
  return [];
}
// The nearest of some times, within reach; t itself when there is none.
export function snapTo(t, times, reach) {
  let best = t, d = reach;
  for (const x of times) if (Math.abs(x - t) < d) { d = Math.abs(x - t); best = x; }
  return best;
}
// How wide a GIF can be made: the usual sizes, or the animation's own where it is smaller than any of them.
export const gifWidths = (W) => { const l = [320, 480, 640, 800].filter((x) => x <= W); return l.length ? l : [W]; };
export const clock = (t, { part = false } = {}) => { const s = Math.max(0, Math.round(t * 100) / 100), m = Math.floor(s / 60), r = s - m * 60; return `${m}:${part ? r.toFixed(2).padStart(5, "0") : String(Math.floor(r)).padStart(2, "0")}`; };
// "1:04.5", "64.5" or "4" as seconds, or null.
export function readClock(text) { const q = /^\s*(?:(\d+):)?(\d+(?:[.,]\d+)?)\s*s?\s*$/.exec(String(text)); return q ? Number(q[1] || 0) * 60 + Number(q[2].replace(",", ".")) : null; }

// What a sound or a video file is, by its first bytes: "mp4", "mov", "webm", "m4a", "mp3", "wav", "ogg", "flac", "aac", or null.
export function mediaType(b) {
  const at = (i, t) => [...t].every((c, k) => b[i + k] === c.charCodeAt(0));
  if (at(4, "ftyp")) return at(8, "M4A ") || at(8, "M4B ") ? "m4a" : at(8, "qt  ") ? "mov" : "mp4";
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return "webm";
  if (at(0, "RIFF") && at(8, "WAVE")) return "wav";
  if (at(0, "OggS")) return "ogg";
  if (at(0, "fLaC")) return "flac";
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return "aac";
  if (at(0, "ID3") || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return "mp3";
  return null;
}

// Only the ground goes, also between two scenes (clear: motion-draw.js): a picture or a shape over the whole of a scene is a
// thing on it, and stays.
export const clearOf = (m) => ({ ...m, clear: true, background: "transparent", scenes: m.scenes.map((s) => (s.background == null ? s : { ...s, background: "transparent" })) });

// Something recorded, as edits.  r: {kind: "voice" | "camera" | "screen", src, w, h, at, seconds, scene: the one shown, corner,
// place: where a screen goes (screenPlaces), lasts(src): seconds of a sound, or null}
//   -> {ops, sel, over: seconds it is longer than there was room for, under: music that plays meanwhile, first: the
//      voices recorded earlier that play there too, where: a screen's place in words}
export const CORNERS = [["bottom right", "Bottom right"], ["bottom left", "Bottom left"], ["top right", "Top right"], ["top left", "Top left"]];
// Where a camera stands: held in its corner by its anchor, so it stays there when it is sized.
export function cameraSpot([W, H], corner = CORNERS[0][0]) {
  const d = Math.round(Math.min(W, H) * 0.3), gap = Math.round(Math.min(W, H) * 0.05), anchor = CORNERS.some(([c]) => c === corner) ? corner : CORNERS[0][0];
  return { d, anchor, x: /right/.test(anchor) ? W - gap : gap, y: /bottom/.test(anchor) ? H - gap : gap };
}
const OWN = /^Your voice/;
// The voices recorded here that are heard between two times: a sound without an end lasts as long as its file.
export function voicesThere(m, from, to, lasts = () => null) {
  const L = layoutOf(m);
  return m.sounds.filter((s) => { if (!OWN.test(s.name || "")) return false; const at = placed(s, L, "at"); return at != null && at < to - 0.05 && at + (s.length ?? lasts(s.src) ?? L.total - at) > from + 0.05; });
}
// Where a screen can go as a scene of its own, the best place first: after the scene shown, or at the end when somebody
// talks on past that scene, as a scene put in there would pull the pictures away from under the words.
// The voices recorded earlier that are heard while this one is; and the edits that leave only this one.
export function besideVoice(m, id, lasts = () => null) {
  const L = layoutOf(m), s = m.sounds.find((x) => x.id === id && OWN.test(x.name || "")), at = s && placed(s, L, "at");
  return at == null ? [] : voicesThere(m, at, at + (s.length ?? lasts(s.src) ?? L.total - at), lasts).filter((x) => x.id !== id);
}
export function onlyOps(m, id, others) {
  const gone = new Set(others);
  return [...others.map((x) => ({ op: "sound.remove", sound: x })), { op: "sound.set", sound: id, set: { name: voiceName(m.sounds.filter((s) => s.id !== id && !gone.has(s.id))) } }];
}
// "Your voice", or the first number nobody has.
function voiceName(sounds) {
  const had = new Set(sounds.map((s) => s.name));
  for (let n = 1; ; n++) { const name = n === 1 ? "Your voice" : `Your voice ${n}`; if (!had.has(name)) return name; }
}
export function screenPlaces(m, scene, lasts = () => null) {
  const L = layoutOf(m), i = Math.max(0, L.scenes.findIndex((s) => s.scene.id === scene)), s = L.scenes[i], called = (x) => `“${(x.scene.name || `Scene ${x.i + 1}`).slice(0, 30)}”`;
  if (!s.scene.elements.length) return [{ value: `in:${s.scene.id}`, label: `in ${called(s)}, which is empty` }];
  const after = { value: `after:${s.scene.id}`, label: `after ${called(s)}` }, end = { value: "end", label: "at the end" }, cut = s.start + s.length;
  if (i === L.scenes.length - 1) return [after];
  const voice = voicesThere(m, cut, cut + 0.11, lasts).some((v) => placed(v, L, "at") < cut - 0.05), camera = (m.over || []).some((e) => e.type === "video" && isNum(e.to) && e.to > cut + 0.05 && (isNum(e.from) ? e.from : 0) < cut - 0.05);
  return voice || camera ? [end, { ...after, label: `${after.label}, though your ${voice && camera ? "voice and camera play" : voice ? "voice plays" : "camera plays"} on there` }] : [after, end];
}
export function recordedOps(m, { kind, src, w, h, at, seconds, scene, corner, place: to, lasts = () => null }) {
  const [W, H] = m.size, total = placeOf(m, null).length, len = Math.max(0.1, snapFrame(seconds, m.fps)), over = Math.max(0, at + len - total);
  if (kind === "voice") {
    const id = freshId(m, "voice");
    const under = m.sounds.filter((s) => !OWN.test(s.name || "") && !s.duck && (s.at || 0) < at + len && (s.loop || s.length == null || (s.at || 0) + s.length > at)).map((s) => s.id);
    return { ops: [{ op: "sound.add", sound: { id, name: voiceName(m.sounds), src, at } }], sel: { kind: "sound", id }, over, under, first: voicesThere(m, at, at + len, lasts).map((s) => s.id) };
  }
  if (kind === "camera") {
    // (its corners as round as the frame is high: a circle also once it is made bigger)
    const id = freshId(m, "you"), { d, ...spot } = cameraSpot(m.size, corner);
    const el = { id, type: "video", name: "Your camera", src, ...spot, w: d, h: d, fit: "cover", radius: Math.round(Math.min(W, H) / 2), ...(at > 0.05 ? { from: at } : {}), ...(at + len < total - 0.05 ? { to: at + len } : {}) };
    return { ops: [{ op: "el.add", scene: "over", el }], sel: { kind: "el", id }, over, under: [], first: [] };
  }
  const places = screenPlaces(m, /^(in|after):/.test(to || "") ? to.slice(to.indexOf(":") + 1) : scene, lasts), where = places.find((p) => p.value === to) || places[0], goes = where.value === "end" ? m.scenes.at(-1).id : where.value.slice(where.value.indexOf(":") + 1);
  const i = m.scenes.findIndex((s) => s.id === goes), cur = m.scenes[i], empty = where.value.startsWith("in:"), room = MAX_SECONDS - total + (empty ? cur.length : 0), length = Math.min(len, room);
  if (length < 0.5) return { ops: [], sel: null, over: len, under: [], first: [] };
  const k = Math.min(W / (w || W), H / (h || H)), id = freshId(m, "recording"), place = empty ? cur.id : freshId(m, "screen", [id]);
  const el = { id, type: "video", name: "Your screen", src, x: W / 2, y: H / 2, w: Math.round((w || W) * k), h: Math.round((h || H) * k) };
  const L = layoutOf(m), cut = L.scenes[i].start + L.scenes[i].length, by = empty ? snapFrame(length - cur.length, m.fps) : length;
  return { ops: [...(empty ? [{ op: "scene.set", scene: place, set: { length } }, { op: "el.add", scene: place, el }] : [{ op: "scene.add", at: i + 1, scene: { id: place, name: "Your screen", length, elements: [el] } }]), ...(cut < L.total - 0.01 ? alongOps(m, cut, by) : [])],
    sel: { kind: "scene", id: place }, over: len - length, under: [], first: [], where: where.value === "end" ? "at the end" : where.label.split(",")[0] };
}
// What starts at a time or later on the clock of the whole, moved with the scenes it belongs to.
function alongOps(m, cut, by) {
  const later = (v) => isNum(v) && v >= cut - 0.02, at = (v) => Math.max(0, r3(v + by));
  return [
    ...m.sounds.filter((s) => s.scene == null && later(s.at)).map((s) => ({ op: "sound.set", sound: s.id, set: { at: at(s.at) } })),
    ...m.captions.filter((c) => c.scene == null && later(c.from)).map((c) => ({ op: "caption.set", caption: c.id, set: { from: at(c.from), to: at(c.to) } })),
    ...["under", "over"].flatMap((k) => (m[k] || []).filter((e) => later(e.from)).map((e) => ({ op: "el.shift", el: e.id, by }))),
  ];
}

// What a browser says when it can't record, as a sentence with what to do.
export function whyNot(e, kind) {
  const thing = { voice: "microphone", camera: "camera", screen: "screen" }[kind];
  if (e?.name === "NotAllowedError" || e?.name === "SecurityError") return kind === "screen" ? "" : `Your browser may not use the ${thing}. Allow it beside the address of this page, then try again`;
  if (e?.name === "NotFoundError" || e?.name === "OverconstrainedError") return `No ${thing} was found on this computer`;
  if (e?.name === "NotReadableError") return `Another app is using the ${thing}. Close it there, then try again`;
  return `The ${thing} couldn't be recorded: ${e?.message || "this browser gave no reason"}`;
}
// The first kind of file the browser can write that the animation can hold.
export function typeFor(kind, can) {
  const list = kind === "voice" ? ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"] : ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  return list.find((t) => can(t)) || "";
}
