// OpenRender motion: the file of an animation (project/motion.json), what may be in it, and the edits made to it.
// Plain JavaScript, runs in Node and browsers. How it looks at a time is motion-time.js; how it is drawn motion-draw.js.
//
//   emptyMotion(), normalize(json)    a file as read: what isn't understood is left out, nothing throws
//   checkMotion(json)                 the same for what somebody writes: the first thing wrong is an OpError
//   applyOps(m, ops)                  -> {motion, results}; all or none (OpError). The ops:
//     doc.set      {set: {size?, fps?, background?, theme?: {name: value | null}, captionStyle?, fonts?}}
//     scene.add    {scene: {...}, at?}          at: its place from 0; the end when left out
//     scene.put    {scene: {id, ...}}           the whole scene again
//     scene.set    {scene, set}                 name, length, background, transition, camera. A null takes a field out
//     scene.remove {scene}                      its captions and sounds go too
//     scene.move   {scene, to}
//     scene.trim   {scene, edge: "start" | "end", by}    by: seconds cut off there (less than 0: given back)
//     scene.stretch {scene, length}             with everything in it
//     el.add       {scene, el: {...}, at?}      scene: a scene's id, or "under" / "over"
//     el.set       {el, set}                    params, format and the like are replaced whole; keys: {prop: [...] | null}
//     el.shift     {el, by?, x?, y?}            by: seconds for from, to and every key; x, y: pixels, its keys too
//     el.remove    {el}                         a group takes what is in it along
//     el.move      {el, to?, scene?}            to: its place in the drawing order, 0 at the bottom
//     key.set      {el | scene, prop, t, value, ease?}   scene: its camera's
//     key.move     {el | scene, prop, t, to}    key.remove {el | scene, prop, t?}   without t: all of them
//     patch        the page's undo (patchOf)
//     caption.add  {caption: {...}}             caption.set {caption, set}, caption.remove {caption}
//     sound.add    {sound: {...}}               sound.set {sound, set}, sound.remove {sound}
//   leaves(m)                         a file as {path: value}, for what changed and who changed the same thing
//   mergeMotion(cur, from, to, clash) the step from -> to put on top of cur; clash(path, {cur, from, to}) -> "to" | "cur"
//   writeMotion(m)                    the text as kept: a key or a point on a line of its own
//   warnings(m)                       what looks wrong, worked out without drawing it

import { OpError } from "./canvas-ops.js";
import { textWidth } from "./board-ops.js";
import { own, badKey } from "./own.js";
import { EASES, FX, KEYABLE, isNum, isTime, timeOf, layoutOf, spanOf, stateOf, windows, placed, rgba, keyed, cameraAt, anchorOf, shownText, resolve, wordsOf, piecesOf, lettersOf, DEFAULT_SIZE, THEME_DEFAULT } from "./motion-time.js";

export { OpError, anchorOf, shownText, resolve, THEME_DEFAULT };
export const MOTION_FILE = "project/motion.json";
export const MAX_SECONDS = 300, MAX_SCENES = 80, MAX_ELEMENTS = 300, MAX_KEYS = 400, MAX_BYTES = 4 << 20;
export const FPS = [12, 24, 25, 30, 50, 60];
export const SIZES = [["Landscape", 1920, 1080], ["Portrait", 1080, 1920], ["Square", 1080, 1080], ["Feed", 1080, 1350]];
export const ANCHORS = ["center", "left", "right", "top", "bottom", "top left", "top right", "bottom left", "bottom right"];
export const ELEMENTS = ["text", "shape", "image", "video", "svg", "group", "code"];
export const TRANSITIONS = ["cut", "fade", "push", "slide", "wipe", "dip"];
export const DIRECTIONS = ["up", "down", "left", "right"];
export const LAYERS = ["under", "over"];
const BLENDS = ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "soft-light", "hard-light", "difference"];

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == null && b == null;
  if (typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}
const r3 = (v) => (isNum(v) ? Math.round(v * 1000) / 1000 : v);
const ID = /^[A-Za-z][\w-]{0,63}$/;

// ---------- what may be in it: field -> a check that gives the value as kept, or throws what is wrong in words

const no = (say) => { throw new OpError(say); };
const num = (min, max) => (v, at) => (isNum(v) ? (v < min || v > max ? no(`${at} is from ${min} to ${max}`) : r3(v)) : no(`${at} is a number`));
const str = (max) => (v, at) => (typeof v === "string" ? (v.length > max ? no(`${at} is at most ${max} characters`) : v) : no(`${at} is text`));
const bool = (v, at) => (typeof v === "boolean" ? v : no(`${at} is true or false`));
const one = (list) => (v, at) => (list.includes(v) ? v : no(`${at} is one of ${list.join(", ")}`));
const time = (v, at) => (isTime(v) ? r3(v) : no(`${at} is seconds, or "end" or "tail" with an offset ("end-0.4")`));
const id = (v, at) => (typeof v === "string" && ID.test(v) && !badKey(v) ? v : no(`${at} is a letter, then letters, digits, - or _`));
const colour = (v, at) => (typeof v === "string" && v.length <= 400 && !/url\s*\(|[<>;{}]/i.test(v) ? v.trim() : no(`${at} is a colour, like #ff6b35 or var(--accent)`));
const ASSET = /^assets\/[\w.@%+-]{1,160}$/;
const asset = (v, at) => (typeof v === "string" && ASSET.test(v.replace(/^(\.\.?\/)+/, "")) ? v.replace(/^(\.\.?\/)+/, "") : no(`${at} is a file of this render, like assets/logo.png (put there with write_file)`));
const easing = (v, at) => {
  if (typeof v === "string" && Object.hasOwn(EASES, v)) return v;
  if (Array.isArray(v) && v.length === 4 && v.every(isNum) && v[0] >= 0 && v[0] <= 1 && v[2] >= 0 && v[2] <= 1) return v.map(r3);
  if (isObj(v) && (v.type === "spring" || v.type === "back")) return clean(v, { type: one(["spring", "back"]), bounce: num(0, 1), amount: num(0, 10) }, at);
  return no(`${at} is ${Object.keys(EASES).join(", ")}, [x1, y1, x2, y2] or {type: "spring", bounce}`);
};
const part = (fields, need = []) => (v, at) => { if (!isObj(v)) no(`${at} is an object`); const out = clean(v, fields, at); for (const k of need) if (out[k] === undefined) no(`${at}.${k} is needed`); return out; };
const listOf = (check, max) => (v, at) => (Array.isArray(v) && v.length <= max ? v.map((x, i) => check(x, `${at}[${i}]`)) : no(`${at} is a list of at most ${max}`));

// An unknown field is said, with the one that was meant: a misspelt name would do nothing without a word.
const MEANT = { colour: "color", fontSize: "size", fontsize: "size", fontWeight: "weight", fontFamily: "font", width: "w", height: "h", rotation: "rotate", angle: "rotate", start: "from", end: "to", duration: "length", delay: "from", background: "fill", letterSpacing: "tracking", borderRadius: "radius", content: "text", textAlign: "align", markup: "svg", href: "src", url: "src", easing: "ease", keyframes: "keys", animate: "keys", z: "depth" };
const near = (k, known) => (known.includes(MEANT[k]) ? MEANT[k] : /^colou?r$/.test(k) && known.includes("fill") ? "fill" : known.find((x) => x.toLowerCase() === k.toLowerCase()) || known.find((x) => x.length > 3 && (x.startsWith(k) || k.startsWith(x))));
function clean(v, fields, at) {
  const out = {};
  for (const k of Object.keys(v)) {
    if (v[k] === undefined || v[k] === null) continue;
    const check = own(fields, k);
    if (!check) { const n = near(k, Object.keys(fields)); no(`${at} has no field ${JSON.stringify(k.slice(0, 40))}${n ? `; did you mean ${n}?` : `; it can have ${Object.keys(fields).join(", ")}`}`); }
    out[k] = check(v[k], `${at}.${k}`);
  }
  return out;
}

// [time, value, ease?], each checked; in the order they come.
const keyList = (value) => (v, at) => {
  if (!Array.isArray(v) || !v.length || v.length > MAX_KEYS) no(`${at} is a list of 1 to ${MAX_KEYS} keys: [[time, value, ease], ...]`);
  const twice = v.find((k, i) => Array.isArray(k) && v.findIndex((q) => Array.isArray(q) && q[0] === k[0]) !== i);
  if (twice) no(`${at} has two keys at ${twice[0]}; a jump is one key with the ease "hold", and it happens at that key`);
  return v.map((k, i) => {
    if (!Array.isArray(k) || k.length < 2 || k.length > 3) no(`${at}[${i}] is [time, value] or [time, value, ease]`);
    return [time(k[0], `${at}[${i}]'s time`), value(k[1], `${at}[${i}]'s value`), ...(k[2] == null ? [] : [easing(k[2], `${at}[${i}]'s ease`)])];
  });
};
const keysOf = (allowed, extra = null) => (v, at) => {
  if (!isObj(v)) no(`${at} is an object: {property: [[time, value, ease], ...]}`);
  const out = {};
  for (const p of Object.keys(v)) {
    if (v[p] == null) continue;
    const check = own(allowed, p) || extra?.(p);
    if (!check) no(`${JSON.stringify(p.slice(0, 40))} can't have keys; ${Object.keys(allowed).join(", ")}${extra ? " and params.<name>" : ""} can`);
    out[p] = keyList(check)(v[p], `${at}.${p}`);
  }
  return Object.keys(out).length ? out : undefined;
};

const PX = num(-20000, 20000), LEN = num(0, 20000);
const ANIM = { x: PX, y: PX, w: LEN, h: LEN, rotate: num(-36000, 36000), scale: num(-100, 100), scaleX: num(-100, 100), scaleY: num(-100, 100), opacity: num(0, 1), blur: num(0, 400), size: num(1, 4000), tracking: num(-1, 5), radius: LEN, strokeWidth: num(0, 2000), draw: num(0, 1), drawFrom: num(0, 1), value: num(-1e15, 1e15), volume: num(0, 2), depth: num(-5, 10), color: colour, fill: colour, stroke: colour };
const CAM = { x: PX, y: PX, zoom: num(0.01, 100), rotate: num(-36000, 36000) };
const fx = part({ type: one(FX), length: num(0.01, 60), ease: easing, direction: one(DIRECTIONS), distance: LEN, scale: num(0, 10), amount: num(0, 400), by: one(["word", "letter", "line"]), each: num(0, 10), order: one(["first", "last", "center"]) }, ["type"]);
const COMMON = {
  id, type: one(ELEMENTS), name: str(120), x: PX, y: PX, anchor: one(ANCHORS), rotate: ANIM.rotate, scale: ANIM.scale, scaleX: ANIM.scaleX, scaleY: ANIM.scaleY,
  opacity: ANIM.opacity, blur: ANIM.blur, depth: ANIM.depth, from: time, to: time, parent: id, clip: id, hidden: bool, blend: one(BLENDS),
  shadow: part({ x: PX, y: PX, blur: num(0, 400), color: colour }), in: fx, out: fx,
  loop: part({ type: one(["float", "pulse", "spin"]), amount: num(-20000, 20000), period: num(0.1, 600) }, ["type"]),
  keys: keysOf(ANIM, (p) => (/^params\.[A-Za-z]\w{0,30}$/.test(p) && !badKey(p.slice(7)) ? (v, at) => (isNum(v) ? v : no(`${at} is a number`)) : null)),
};
const FIELDS = {
  text: { text: str(4000), w: LEN, h: LEN, size: ANIM.size, weight: num(100, 1000), font: str(120), italic: bool, color: colour, align: one(["left", "center", "right"]), lineHeight: num(0.5, 5), tracking: ANIM.tracking,
    maxLines: num(1, 50), fit: one(["shrink"]), value: ANIM.value, format: part({ decimals: num(0, 8), group: bool, prefix: str(20), suffix: str(20) }),
    marks: listOf(part({ text: str(400), color: colour, weight: num(100, 1000) }, ["text"]), 20) },
  shape: { shape: one(["rect", "ellipse", "line", "polygon", "path"]), w: LEN, h: LEN, radius: LEN, fill: colour, stroke: colour, strokeWidth: ANIM.strokeWidth, dash: listOf(num(0, 4000), 8), cap: one(["round", "butt", "square"]),
    sides: num(3, 60), d: (v, at) => (typeof v === "string" && v.length <= 60000 && /^\s*[Mm][\s\d.,eE+\-MmLlHhVvCcSsQqTtAaZz]*$/.test(v) ? v : no(`${at} is an SVG path: it starts with M and has only its letters and numbers`)), box: listOf(LEN, 2), draw: ANIM.draw, drawFrom: ANIM.drawFrom },
  image: { src: asset, w: LEN, h: LEN, fit: one(["cover", "contain", "fill"]), radius: LEN, alt: str(400) },
  video: { src: asset, w: LEN, h: LEN, fit: one(["cover", "contain", "fill"]), radius: LEN, start: num(0, 36000), volume: ANIM.volume, repeat: bool, alt: str(400) },
  svg: { svg: (v, at) => (typeof v === "string" && v.length <= 400000 && /<svg[\s>]/i.test(v) ? (/<foreignObject/i.test(v) ? no(`${at} has foreignObject, HTML inside an SVG, which no video can hold: use a text element`) : v) : no(`${at} is the markup of an SVG, <svg ...>...</svg>`)), w: LEN, h: LEN, alt: str(400) },
  group: { w: LEN, h: LEN, stagger: part({ each: num(0, 10), order: one(["first", "last", "center"]) }, ["each"]) },
  code: { code: str(60000), w: LEN, h: LEN, params: (v, at) => { if (!isObj(v)) no(`${at} is an object of numbers and words`); const out = {}; for (const k of Object.keys(v)) { if (!/^[A-Za-z]\w{0,30}$/.test(k) || badKey(k)) no(`${at}: ${JSON.stringify(k.slice(0, 40))} isn't a name`); if (!isNum(v[k]) && typeof v[k] !== "string") no(`${at}.${k} is a number or text`); out[k] = v[k]; } return out; } },
};
export const fieldsOf = (type) => ({ ...COMMON, ...own(FIELDS, type) });
const NEEDS = { text: ["text"], image: ["src"], video: ["src"], svg: ["svg"], code: ["code"] };

function element(v, at = "element") {
  if (!isObj(v)) no(`${at} is an object with an id and a type`);
  if (v.id === undefined) no(`${at} needs an id`);
  const name = `${at} ${String(v.id).slice(0, 64)}`;
  if (!ELEMENTS.includes(v.type)) no(`${name}: type is one of ${ELEMENTS.join(", ")}`);
  const out = clean(v, fieldsOf(v.type), name);
  for (const k of NEEDS[v.type] || []) if (out[k] === undefined) no(`${name}: ${k} is needed`);
  if (v.type === "shape" && out.shape === "path" && !out.d) no(`${name}: d is needed: the path`);
  return out;
}
const elements = (v, at) => { if (!Array.isArray(v) || v.length > MAX_ELEMENTS) no(`${at} is a list of at most ${MAX_ELEMENTS} elements`); return v.map((e) => element(e, at.startsWith("scene") ? `${at.replace(/\.elements$/, "")}: element` : "element")); };
const SCENE = {
  id, name: str(120), length: num(0.1, MAX_SECONDS), background: colour,
  transition: part({ type: one(TRANSITIONS), length: num(0.05, 10), ease: easing, direction: one(DIRECTIONS), color: colour }, ["type"]),
  camera: part({ ...CAM, keys: keysOf(CAM) }), elements,
};
function scene(v, at = "scene") {
  if (!isObj(v) || v.id === undefined) no(`${at} is an object with an id`);
  const name = `scene ${String(v.id).slice(0, 64)}`, out = clean(v, SCENE, name);
  if (out.length === undefined) no(`${name}: length is needed, in seconds`);
  if (LAYERS.includes(out.id)) no(`a scene can't be called ${out.id}`);
  out.elements ||= [];
  return out;
}
const CAPTION = { id, text: str(600), from: num(0, MAX_SECONDS), to: num(0, MAX_SECONDS), scene: id };
const SOUND = { id, name: str(120), src: asset, at: num(0, MAX_SECONDS), start: num(0, 36000), length: num(0.05, MAX_SECONDS), volume: num(0, 2), fadeIn: num(0, 60), fadeOut: num(0, 60), loop: bool, scene: id, duck: part({ under: id, to: num(0, 1) }, ["under"]) };
const caption = (v, at = "caption") => { const c = part(CAPTION, ["id", "text", "from", "to"])(v, at); if (!(c.to > c.from)) no(`caption ${c.id}: to comes after from`); return c; };
const sound = (v, at = "sound") => part(SOUND, ["id", "src"])(v, at);
const side = num(160, 3840);
const THEME = (v, at) => { if (!isObj(v)) no(`${at} is an object: {name: colour or font}`); const out = {}; for (const k of Object.keys(v)) { if (v[k] == null) continue; if (!/^[A-Za-z][\w-]{0,40}$/.test(k) || badKey(k)) no(`${at}: ${JSON.stringify(k.slice(0, 40))} isn't a name`); out[k] = colour(v[k], `${at}.${k}`); } return out; };
const DOC = {
  v: () => 1, size: (v, at) => (Array.isArray(v) && v.length === 2 && v.every((x) => isNum(x) && x % 2 === 0) ? v.map((x) => side(x, at)) : no(`${at} is [width, height], even numbers from 160 to 3840`)),
  fps: (v, at) => (FPS.includes(v) ? v : no(`${at} is one of ${FPS.join(", ")}`)), background: colour, theme: THEME,
  fonts: listOf(part({ name: str(80), src: asset, weight: str(20), italic: bool }, ["name", "src"]), 20),
  captionStyle: part({ font: str(120), size: num(8, 400), color: colour, plate: colour, position: one(["bottom", "middle", "top"]), weight: num(100, 1000) }),
  under: (v) => elements(v, "under"), over: (v) => elements(v, "over"),
  scenes: (v, at) => (Array.isArray(v) && v.length <= MAX_SCENES ? v.map((s) => scene(s)) : no(`${at} is a list of at most ${MAX_SCENES} scenes`)),
  captions: listOf((c) => caption(c), 2000), sounds: listOf((s) => sound(s), 40),
};

export const emptyMotion = () => ({
  v: 1, size: [1920, 1080], fps: 30, background: "var(--ground)", theme: { ...THEME_DEFAULT },
  scenes: [{ id: "s1", name: "Scene 1", length: 4, elements: [] }], captions: [], sounds: [],
});

// What holds for the file as a whole: ids, what names what, how long it is.
function whole(m) {
  const ids = new Map(), take = (i, what) => { if (ids.has(i)) no(`the id ${JSON.stringify(i)} is there twice (${ids.get(i)} and ${what}); every id is used once in the whole file`); ids.set(i, what); };
  if (!m.scenes.length) no("an animation has at least one scene");
  let total = 0;
  for (const [list, place] of lists(m)) {
    if (!LAYERS.includes(place)) take(place, "a scene");
    for (const e of list) take(e.id, `a ${e.type}`);
  }
  for (const s of m.scenes) total += s.length;
  if (total > MAX_SECONDS + 1e-6) no(`that makes it ${Math.round(total * 10) / 10} seconds long; an animation is at most ${MAX_SECONDS}`);
  for (const c of m.captions) take(c.id, "a caption");
  for (const s of m.sounds) take(s.id, "a sound");
  for (const x of [...m.captions, ...m.sounds]) if (x.scene != null && !m.scenes.some((s) => s.id === x.scene)) no(`${x.id}: there is no scene ${x.scene}`);
  for (const [list, place] of lists(m)) {
    const by = new Map(list.map((e) => [e.id, e]));
    for (const e of list) {
      const seen = new Set([e.id]);
      for (let p = e; p.parent != null; p = by.get(p.parent)) {
        if (by.get(p.parent)?.type !== "group") no(`${p.id}: parent is a group in the same ${LAYERS.includes(place) ? "layer" : "scene"}, and ${p.parent} isn't`);
        if (seen.has(p.parent)) no(`${e.id}: a group can't be inside itself`);
        seen.add(p.parent);
      }
      if (e.clip != null && (e.clip === e.id || !by.has(e.clip))) no(`${e.id}: clip is another element in the same scene, and ${e.clip} isn't`);
      if (e.clip != null && by.get(e.clip).clip != null) no(`${e.id}: ${e.clip} is clipped itself, so it can't clip another`);
    }
  }
  return m;
}
// Each list of elements with the place it is in: "under", the scenes' ids, "over".
export const lists = (m) => [...(m.under ? [[m.under, "under"]] : []), ...m.scenes.map((s) => [s.elements, s.id]), ...(m.over ? [[m.over, "over"]] : [])];

export function checkMotion(j) {
  if (!isObj(j)) no("an animation is a JSON object with scenes");
  const m = clean(j, DOC, "the animation");
  return whole({ v: 1, size: [1920, 1080], fps: 30, ...m, scenes: m.scenes || [], captions: m.captions || [], sounds: m.sounds || [] });
}

// A file as it is on disk, whoever wrote it: each thing that doesn't pass is left out, so the rest still shows.
export function normalize(j) {
  try { return checkMotion(j); } catch {}
  const e = emptyMotion(), src = isObj(j) ? j : {}, out = { v: 1, size: e.size, fps: e.fps }, ids = new Set();
  const good = (fn) => { try { return fn(); } catch { return undefined; } };
  const fresh = (x) => { if (!x || ids.has(x.id)) return false; ids.add(x.id); return true; };
  for (const k of ["size", "fps", "background", "theme", "fonts", "captionStyle"]) { const v = src[k] == null ? undefined : good(() => DOC[k](src[k], k)); if (v !== undefined) out[k] = v; }
  const els = (list) => {
    let got = (Array.isArray(list) ? list : []).slice(0, MAX_ELEMENTS).map((x) => good(() => element(x)) || good(() => element(Object.fromEntries(Object.entries(x).filter(([k, v]) => { const f = own(fieldsOf(x.type), k); return f && good(() => (f(v, k), true)); }))))).filter(fresh);
    const by = (i) => got.find((x) => x.id === i);
    for (const x of got) {
      if (x.parent != null) { const seen = new Set([x.id]); for (let p = x; p; p = p.parent == null ? null : by(p.parent)) if (p.parent != null && (by(p.parent)?.type !== "group" || seen.has(p.parent))) { delete x.parent; break; } else seen.add(p.parent); }
      if (x.clip != null && (x.clip === x.id || !by(x.clip) || by(x.clip).clip != null)) delete x.clip;
    }
    return got;
  };
  if (src.under) out.under = els(src.under);
  let left = MAX_SECONDS;
  out.scenes = (Array.isArray(src.scenes) ? src.scenes : []).slice(0, MAX_SCENES).map((s) => {
    if (!isObj(s)) return null;
    const { elements: list, ...rest } = s;
    let sc = good(() => scene({ ...rest }));
    if (!sc) { const keep = {}; for (const k of Object.keys(rest)) if (own(SCENE, k) && good(() => (SCENE[k](rest[k], k), true))) keep[k] = rest[k]; sc = good(() => scene({ length: 3, ...keep })); }
    if (!sc || !fresh(sc)) return null;
    sc.length = Math.min(sc.length, left); left = r3(left - sc.length);
    sc.elements = els(list);
    return sc.length >= 0.1 ? sc : null;
  }).filter(Boolean);
  if (!out.scenes.length) out.scenes = e.scenes.filter((s) => !ids.has(s.id)).concat(ids.has("s1") ? [{ id: "scene-1", length: 4, elements: [] }] : []);
  if (src.over) out.over = els(src.over);
  const there = (x) => x.scene == null || out.scenes.some((s) => s.id === x.scene);
  out.captions = (Array.isArray(src.captions) ? src.captions : []).map((c) => good(() => caption(c))).filter((c) => c && there(c) && fresh(c));
  out.sounds = (Array.isArray(src.sounds) ? src.sounds : []).map((c) => good(() => sound(c))).filter((c) => c && there(c) && fresh(c));
  return out;
}

// ---------- the text as kept

const flat = (v) => Array.isArray(v) && v.every((x) => x === null || typeof x !== "object" || (Array.isArray(x) && x.every((y) => typeof y !== "object")) || (isObj(x) && Object.values(x).every((y) => typeof y !== "object")));
const ORDER = ["id", "type", "name", "length", "transition", "background", "camera", "elements", "text", "shape", "src"];
function print(v, pad) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const line = () => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(", ")}]` : `{${Object.keys(v).filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}: ${JSON.stringify(v[k])}`).join(", ")}}`);
  if (Array.isArray(v) && v.every((x) => x === null || typeof x !== "object")) return line();
  if (Array.isArray(v) && flat(v) && v.every(Array.isArray)) return `[${v.map((x) => print(x, pad)).join(", ")}]`;
  if (isObj(v) && Object.values(v).every((x) => x === null || typeof x !== "object") && Object.keys(v).length <= 8 && !Object.values(v).some((x) => typeof x === "string" && (x.length > 60 || /[\n"\\]/.test(x)))) return line();
  const inner = `${pad}  `;
  if (Array.isArray(v)) return v.length ? `[\n${v.map((x) => inner + print(x, inner)).join(",\n")}\n${pad}]` : "[]";
  const ks = Object.keys(v);
  return ks.length ? `{\n${ks.map((k) => `${inner}${JSON.stringify(k)}: ${print(v[k], inner)}`).join(",\n")}\n${pad}}` : "{}";
}
const sorted = (o, first) => Object.fromEntries([...first.filter((k) => o[k] !== undefined), ...Object.keys(o).filter((k) => !first.includes(k) && o[k] !== undefined)].map((k) => [k, o[k]]));
const tidyEl = (e) => { const o = sorted(e, ["id", "type", "name", "parent", "shape", "text", "src", "x", "y", "anchor", "w", "h"]); if (o.keys) { const k = o.keys; delete o.keys; o.keys = k; } return o; };
export function writeMotion(m) {
  const out = sorted(m, ["v", "size", "fps", "background", "theme", "fonts", "captionStyle", "under", "scenes", "over", "captions", "sounds"]);
  for (const k of LAYERS) if (out[k]) { if (out[k].length) out[k] = out[k].map(tidyEl); else delete out[k]; }
  out.scenes = m.scenes.map((s) => { const { elements, ...rest } = s; return { ...sorted(rest, ORDER), elements: elements.map(tidyEl) }; });
  return print(out, "") + "\n";
}

// ---------- edits

const KNOWN = ["doc.set", "scene.add", "scene.put", "scene.set", "scene.remove", "scene.move", "scene.trim", "scene.stretch", "el.add", "el.set", "el.shift", "el.remove", "el.move", "key.set", "key.move", "key.remove", "caption.add", "caption.set", "caption.remove", "sound.add", "sound.set", "sound.remove"];
export const OPS = KNOWN;

export function findEl(m, i) {
  for (const [list, place] of lists(m)) { const at = list.findIndex((e) => e.id === i); if (at >= 0) return { el: list[at], list, at, place, scene: m.scenes.find((s) => s.id === place) || null }; }
  return null;
}
// The place of a scene in time, or of the layers over and under them all: for "end" and "tail".
export const placeOf = (m, place) => { const L = layoutOf(m); return L.scenes.find((x) => x.scene.id === place) || { start: 0, length: L.total, tail: L.total, into: 0, i: 0, scene: null }; };
const shiftT = (v, by) => (isNum(v) ? r3(v + by) : v);
const eachTime = (el, fn) => {
  for (const k of ["from", "to"]) if (el[k] !== undefined) el[k] = fn(el[k], k);
  for (const p in el.keys || {}) for (const k of el.keys[p]) k[0] = fn(k[0], p);
};
const setIn = (thing, set, fields, name) => {
  if (!isObj(set)) no("set is an object with the fields to change");
  for (const k of Object.keys(set)) {
    if (k === "id" || k === "type" || k === "elements") { if (!same(set[k], thing[k])) no(`${name}: ${k} can't be changed here`); continue; }
    if (set[k] === null) { if (!own(fields, k)) clean({ [k]: 0 }, fields, name); delete thing[k]; continue; }
    const [[, v] = []] = Object.entries(clean({ [k]: set[k] }, fields, name));
    if (v === undefined) delete thing[k]; else thing[k] = v;
  }
};
const near2 = (a, b, fps) => Math.abs(a - b) < 0.5 / fps;

export function applyOps(motion, ops) {
  if (!Array.isArray(ops) || !ops.length) no("ops is a list of edits, like [{op: \"el.set\", el: \"title\", set: {text: \"Hello\"}}]");
  if (ops.length > 2000) no("at most 2000 ops at once");
  const m = clone(motion), results = [];
  const sceneOf = (i) => m.scenes.find((s) => s.id === i) || no(`there is no scene ${JSON.stringify(i)}; the scenes are ${m.scenes.map((s) => s.id).join(", ")}`);
  const some = (ids) => `${ids.slice(0, 30).join(", ") || "none yet"}${ids.length > 30 ? ", ..." : ""}`;
  const elOf = (i) => findEl(m, i) || no(`there is no element ${JSON.stringify(i)}${m.scenes.some((s) => s.id === i) ? " (that is a scene: scene.set)" : `; the elements are ${some([...LAYERS.flatMap((l) => m[l] || []), ...m.scenes.flatMap((s) => s.elements || [])].map((e) => e.id))}`}`);
  const listAt = (p) => (LAYERS.includes(p) ? (m[p] ||= []) : sceneOf(p).elements);
  const put = (list, x, at) => { const i = at == null ? list.length : Math.max(0, Math.min(list.length, Math.round(num(0, 1e6)(at, "at")))); list.splice(i, 0, x); };
  const inList = (what, i) => { const at = m[`${what}s`].findIndex((x) => x.id === i); if (at < 0) no(`there is no ${what} ${JSON.stringify(i)}; the ${what}s are ${some(m[`${what}s`].map((x) => x.id))}`); return at; };
  const keysAt = (o) => {
    const on = o.el != null ? elOf(o.el) : { el: (sceneOf(o.scene).camera ||= {}), place: o.scene, camera: true };
    if (typeof o.prop !== "string") no("prop is the property the key is on, like x or opacity");
    const s = placeOf(m, on.place), list = on.el.keys?.[o.prop];
    const at = (t) => { const want = timeOf(time(t, "t"), s); return (list || []).findIndex((k) => k[0] === t || near2(timeOf(k[0], s), want, m.fps)); };
    const keep = (next) => { const c = on.camera ? part({ ...CAM, keys: keysOf(CAM) }) : (v, n) => clean(v, fieldsOf(on.el.type), n); const k = { ...on.el.keys, [o.prop]: next?.length ? next : null }; const v = c({ keys: k }, o.el ?? `${o.scene}'s camera`).keys; if (v) { for (const p in v) v[p].sort((a, b) => timeOf(a[0], s) - timeOf(b[0], s)); on.el.keys = v; } else delete on.el.keys; };
    return { on, list, at, keep, missing: () => no(`${o.el ?? `${o.scene}'s camera`} has no key of ${o.prop} at ${o.t}${list ? `; its keys are at ${list.map((k) => k[0]).join(", ")}` : "; it has no keys of it"}`) };
  };
  const DO = {
    "doc.set"(o) {
      if (!isObj(o.set)) no("set is an object with the fields to change");
      const { theme, ...set } = o.set;
      for (const k of ["scenes", "captions", "sounds", "under", "over", "v"]) if (k in set) no(`doc.set doesn't change ${k}; there are ops for that`);
      setIn(m, set, DOC, "the animation");
      for (const k of ["size", "fps"]) if (set[k] === null) m[k] = emptyMotion()[k];
      if (theme === null) delete m.theme;
      else if (theme !== undefined) { const t = { ...(m.theme || {}) }; for (const k of Object.keys(theme)) if (theme[k] === null) delete t[k]; m.theme = { ...t, ...THEME(theme, "theme") }; }
    },
    "scene.add"(o) { const s = scene(o.scene); if (m.scenes.length >= MAX_SCENES) no(`an animation has at most ${MAX_SCENES} scenes`); put(m.scenes, s, o.at); return { scene: s.id }; },
    "scene.put"(o) { const s = scene(o.scene), i = m.scenes.findIndex((x) => x.id === s.id); if (i < 0) no(`there is no scene ${s.id}; scene.add makes one`); m.scenes[i] = s; return { scene: s.id }; },
    "scene.set"(o) { const s = sceneOf(o.scene); setIn(s, o.set, SCENE, `scene ${s.id}`); if (s.length === undefined) no("a scene has a length"); return { scene: s.id }; },
    "scene.remove"(o) { const s = sceneOf(o.scene); if (m.scenes.length === 1) no("the only scene can't be removed; put another one in first"); m.scenes.splice(m.scenes.indexOf(s), 1); for (const k of ["captions", "sounds"]) m[k] = m[k].filter((x) => x.scene !== s.id); return { scene: s.id }; },
    "scene.move"(o) { const s = sceneOf(o.scene); m.scenes.splice(m.scenes.indexOf(s), 1); put(m.scenes, s, o.to ?? no("to is the scene's new place, from 0")); return { scene: s.id }; },
    "scene.trim"(o) {
      const s = sceneOf(o.scene), by = num(-MAX_SECONDS, MAX_SECONDS)(o.by, "by"), edge = one(["start", "end"])(o.edge ?? "end", "edge"), len = r3(s.length - by), was = placeOf(m, s.id);
      if (len < 0.1) no("a scene is at least 0.1 seconds long");
      if (edge === "start") {
        const bake = (el, camera) => {
          for (const p in el.keys || {}) {
            const ks = el.keys[p], v = keyed(ks, by, was), old = ks.filter((k) => isNum(k[0]) && k[0] < by);
            if (old.length && by > 0) { const rest = ks.filter((k) => !old.includes(k)); el.keys[p] = rest.length && rest.some((k) => timeOf(k[0], was) <= by + 1e-6) ? rest : [[by, isNum(v) ? r3(v) : v], ...rest]; }
            for (const k of el.keys[p]) k[0] = shiftT(k[0], -by);
          }
          if (camera) return;
          if (isNum(el.from ?? 0)) { const f = r3((el.from ?? 0) - by); if (f < 0 && el.in) delete el.in; if (f > 0) el.from = f; else delete el.from; }
          if (isNum(el.to)) el.to = r3(el.to - by);
        };
        if (s.camera) bake(s.camera, true);
        for (const e of s.elements) bake(e);
        // What is over by then goes, and a group takes what is in it along.
        const gone = new Set(s.elements.filter((e) => isNum(e.to) && e.to <= 0).map((e) => e.id));
        for (let n = -1; n !== gone.size;) { n = gone.size; for (const e of s.elements) if (gone.has(e.parent)) gone.add(e.id); }
        s.elements = s.elements.filter((e) => !gone.has(e.id));
        const ids = new Set(s.elements.map((e) => e.id));
        s.elements = dropLoose(s.elements, ids);
        for (const c of m.captions) if (c.scene === s.id) { c.from = Math.max(0, r3(c.from - by)); c.to = r3(c.to - by); }
        m.captions = m.captions.filter((c) => c.to > c.from);
        for (const x of m.sounds) if (x.scene === s.id) { const at = (x.at ?? 0) - by; if (at < 0) x.start = r3((x.start ?? 0) - at); x.at = r3(Math.max(0, at)); }
      }
      s.length = len;
      return { scene: s.id, length: len };
    },
    "scene.stretch"(o) {
      const s = sceneOf(o.scene), len = num(0.1, MAX_SECONDS)(o.length, "length"), k = len / s.length, f = (v) => (isNum(v) ? r3(v * k) : v);
      for (const e of s.elements) { eachTime(e, f); for (const x of ["in", "out"]) if (e[x]) { if (e[x].length) e[x].length = r3(Math.max(0.01, e[x].length * k)); if (e[x].each) e[x].each = r3(e[x].each * k); } }
      if (s.camera) eachTime(s.camera, f);
      for (const c of m.captions) if (c.scene === s.id) { c.from = f(c.from); c.to = f(c.to); }
      for (const x of m.sounds) if (x.scene === s.id && x.at) x.at = f(x.at);
      s.length = len;
      return { scene: s.id, length: len };
    },
    "el.add"(o) { const e = element(o.el), list = listAt(o.scene ?? no("scene is the scene it goes in, or \"under\" or \"over\"")); if (list.length >= MAX_ELEMENTS) no(`a scene has at most ${MAX_ELEMENTS} elements`); put(list, e, o.at); return { el: e.id }; },
    "el.set"(o) {
      const { el } = elOf(o.el), set = isObj(o.set) ? { ...o.set } : no("set is an object with the fields to change");
      if (isObj(set.keys)) { const k = { ...el.keys, ...set.keys }; set.keys = Object.values(k).some((v) => v != null) ? k : null; }
      const keys = "keys" in set ? set.keys || {} : el.keys || {};
      for (const p of Object.keys(set)) if (set[p] != null && keys[p] && KEYABLE.includes(p) && !same(set[p], el[p])) no(`${el.id}.${p} has keys, and they win over a plain value: change them with key.set${p === "x" || p === "y" ? `, move them all with el.shift {${p}: pixels}` : ""}, or take them out with el.set {keys: {${p}: null}}`);
      setIn(el, set, fieldsOf(el.type), el.id);
      for (const k of NEEDS[el.type] || []) if (el[k] === undefined) no(`${el.id}: ${k} is needed`);
      return { el: el.id };
    },
    "el.shift"(o) {
      const { el } = elOf(o.el);
      if (o.by != null) { const by = num(-MAX_SECONDS, MAX_SECONDS)(o.by, "by"); if (el.from === undefined) el.from = 0; eachTime(el, (v) => shiftT(v, by)); if (el.from === 0) delete el.from; }
      for (const p of ["x", "y"]) if (o[p] != null) { const d = PX(o[p], p), W = m.size[p === "x" ? 0 : 1]; if (el.keys?.[p]) for (const k of el.keys[p]) k[1] = r3(k[1] + d); else el[p] = r3((el[p] ?? (el.type === "group" ? 0 : W / 2)) + d); }
      return { el: el.id };
    },
    "el.remove"(o) {
      const at = elOf(o.el), gone = new Set([at.el.id]);
      for (let n = -1; n !== gone.size;) { n = gone.size; for (const e of at.list) if (gone.has(e.parent)) gone.add(e.id); }
      const left = at.list.filter((e) => !gone.has(e.id));
      for (const e of left) if (gone.has(e.clip)) delete e.clip;
      at.list.splice(0, at.list.length, ...left);
      return { el: at.el.id, removed: [...gone] };
    },
    "el.move"(o) {
      const at = elOf(o.el), to = o.scene != null && o.scene !== at.place ? listAt(o.scene) : at.list;
      at.list.splice(at.at, 1);
      put(to, at.el, o.to);
      if (to !== at.list) { if (at.el.type === "group" && at.list.some((e) => e.parent === at.el.id)) no("a group with elements in it can't go to another scene"); delete at.el.parent; delete at.el.clip; for (const e of at.list) if (e.clip === at.el.id) delete e.clip; }
      return { el: at.el.id };
    },
    "key.set"(o) {
      const k = keysAt(o), i = k.at(o.t), list = [...(k.list || [])], old = i < 0 ? null : list[i];
      const key = [old && isNum(o.t) && old[0] !== o.t && isNum(old[0]) ? old[0] : o.t, o.value ?? old?.[1] ?? no("value is needed"), o.ease !== undefined ? o.ease : old?.[2]];
      if (key[2] == null) key.pop();
      if (i < 0) list.push(key); else list[i] = key;
      k.keep(list);
      return o.el != null ? { el: o.el } : { scene: o.scene };
    },
    "key.move"(o) {
      const k = keysAt(o), i = k.at(o.t);
      if (i < 0) k.missing();
      const j = k.at(o.to);
      if (j >= 0 && j !== i) no(`there is a key of ${o.prop} at ${o.to} already`);
      k.keep(k.list.map((x, n) => (n === i ? [time(o.to, "to"), ...x.slice(1)] : x)));
      return o.el != null ? { el: o.el } : { scene: o.scene };
    },
    "key.remove"(o) {
      const k = keysAt(o), i = o.t == null ? 0 : k.at(o.t);
      if (i < 0 || !k.list) k.missing();
      k.keep(o.t == null ? [] : k.list.filter((_, n) => n !== i));
      return o.el != null ? { el: o.el } : { scene: o.scene };
    },
  };
  // The page's own undo (patchOf): the fields as they were, whatever they belong to.
  DO.patch = (o) => {
    if (!isObj(o.set) || !isObj(o.order ?? {})) no("a patch has set and order");
    const next = patched(m, o);
    for (const k of Object.keys(m)) delete m[k];
    Object.assign(m, next);
  };
  for (const what of ["caption", "sound"]) {
    const check = what === "caption" ? caption : sound, fields = what === "caption" ? CAPTION : SOUND, all = `${what}s`;
    DO[`${what}.add`] = (o) => { const c = check(o[what]); m[all].push(c); if (what === "caption") m.captions.sort((a, b) => a.from - b.from); return { [what]: c.id }; };
    DO[`${what}.set`] = (o) => { const at = inList(what, o[what]); setIn(m[all][at], o.set, fields, `${what} ${o[what]}`); m[all][at] = check(m[all][at]); return { [what]: o[what] }; };
    DO[`${what}.remove`] = (o) => { m[all].splice(inList(what, o[what]), 1); return { [what]: o[what] }; };
  }
  ops.forEach((o, i) => {
    try {
      const f = isObj(o) && own(DO, o.op);
      if (!f) no(`op is one of ${KNOWN.join(", ")}`);
      results.push(f(o) || {});
    } catch (e) { if (ops.length > 1 && e instanceof OpError) e.message = `Op ${i + 1} (${String(o?.op).slice(0, 40)}): ${e.message}`; throw e; }
  });
  if (ops.some((o) => o.op === "patch")) return { motion: checkMotion(m), results };
  whole(m);
  return { motion: m, results };
}
// Elements whose group or clip is gone let go of it.
function dropLoose(list, ids) { return list.map((e) => { if ((e.parent == null || ids.has(e.parent)) && (e.clip == null || ids.has(e.clip))) return e; const x = { ...e }; if (!ids.has(x.parent)) delete x.parent; if (!ids.has(x.clip)) delete x.clip; return x; }); }

// ---------- what changed, and one change put on top of another

// A file as a tree whose branches have names: things by id, keys by their time. The order of things is a list of ids.
function tree(m) {
  const by = (list) => Object.fromEntries((list || []).map((x) => [x.id, x]));
  const keys = (k) => Object.fromEntries(Object.entries(k).map(([p, list]) => [p, Object.fromEntries(list.map(([t, ...v]) => [`@${t}`, v]))]));
  const thing = (x) => (x.keys ? { ...x, keys: keys(x.keys) } : x);
  const { scenes, captions, sounds, under, over, ...doc } = m;
  const els = {}, orders = { scenes: scenes.map((s) => s.id) }, place = {};
  for (const [list, p] of lists(m)) { orders[p] = list.map((e) => e.id); for (const e of list) { els[e.id] = thing(e); place[e.id] = p; } }
  return { doc, scene: Object.fromEntries(scenes.map(({ elements: _, ...s }) => [s.id, s.camera ? { ...s, camera: thing(s.camera) } : s])), el: els, caption: by(captions), sound: by(sounds), orders, place };
}
function untree(t) {
  const unkey = (k) => Object.fromEntries(Object.entries(k).map(([p, o]) => [p, Object.entries(o).map(([at, v]) => { const s = at.slice(1), n = Number(s); return [s !== "" && !Number.isNaN(n) ? n : s, ...v]; })]).filter(([, l]) => l.length));
  const thing = (x) => { if (!x.keys) return x; const k = unkey(x.keys), { keys: _, ...rest } = x; return Object.keys(k).length ? { ...rest, keys: k } : rest; };
  const scenes = t.orders.scenes.filter((i) => t.scene[i]).map((i) => { const s = t.scene[i]; return { ...s, ...(s.camera ? { camera: thing(s.camera) } : {}), elements: [] }; });
  const m = { ...t.doc, scenes, captions: Object.values(t.caption).sort((a, b) => a.from - b.from), sounds: Object.values(t.sound) };
  const sortKeys = (x, p) => { for (const k in x.keys || {}) x.keys[k].sort((a, b) => timeOf(a[0], p) - timeOf(b[0], p)); };
  for (const p of LAYERS) if (t.orders[p]?.length) m[p] = t.orders[p].filter((i) => t.el[i] && t.place[i] === p).map((i) => thing(t.el[i]));
  for (const s of scenes) s.elements = (t.orders[s.id] || []).filter((i) => t.el[i] && t.place[i] === s.id).map((i) => thing(t.el[i]));
  for (const [list, p] of lists(m)) { const at = placeOf(m, p); for (const e of list) sortKeys(e, at); if (at.scene?.camera) sortKeys(at.scene.camera, at); const ids = new Set(list.map((e) => e.id)); list.splice(0, list.length, ...dropLoose(list, ids)); }
  for (const k of ["captions", "sounds"]) m[k] = m[k].filter((x) => x.scene == null || scenes.some((s) => s.id === x.scene));
  return m;
}
export function leaves(m) {
  const out = new Map(), walk = (v, path) => { if (isObj(v) && path.length < 6) for (const k of Object.keys(v)) walk(v[k], [...path, k]); else out.set(path.join("/"), v); };
  walk(tree(m), []);
  return out;
}

// From a to b as one op, field by field, and back again on what is there by then: {op: "patch", set: {path: value | null},
// order: {place: [before, after]}}.
export function patchOf(a, b) {
  const A = leaves(a), B = leaves(b), set = {}, order = {};
  for (const p of new Set([...A.keys(), ...B.keys()])) {
    if (same(A.get(p), B.get(p))) continue;
    if (p.startsWith("orders/")) order[p.slice(7)] = [A.get(p) || [], B.get(p) || []];
    else set[p] = B.get(p) ?? null;
  }
  return { op: "patch", set, order };
}
function patched(m, o) {
  const t = clone(tree(m)), list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  const made = new Set(Object.entries(o.set).filter(([p, v]) => v != null && /^\w+\/[^/]+\/(type|length|text|src)$/.test(p)).map(([p]) => p.split("/").slice(0, 2).join("/")));
  for (const [p, v] of Object.entries(o.set)) {
    const path = p.split("/"), last = path.at(-1);
    if (path.some(badKey) || !["doc", "scene", "el", "caption", "sound", "place"].includes(path[0]) || path.length < 2) no("a patch names something that isn't in an animation");
    // What somebody took out meanwhile stays out.
    if (path[0] !== "doc" && path.length > 2 && !own(t[path[0]], path[1]) && !made.has(path.slice(0, 2).join("/"))) continue;
    const up = [t];
    for (const k of path.slice(0, -1)) { const x = up.at(-1); if (!isObj(own(x, k))) { if (v === null) break; x[k] = {}; } up.push(x[k]); }
    if (up.length < path.length) continue;
    if (v !== null) { up.at(-1)[last] = v; continue; }
    delete up.at(-1)[last];
    for (let i = path.length - 1; i > 1 && !Object.keys(up[i]).length; i--) delete up[i - 1][path[i - 1]];
  }
  for (const [p, v] of Object.entries(o.order || {})) { if (badKey(p) || !Array.isArray(v)) no("a patch's order is {place: [before, after]}"); t.orders[p] = order(t.orders[p] || [], list(v[0]), list(v[1])); }
  return untree(t);
}

// held: the step takes something back, so what is in cur and not the step's stays, and so does the scene it is in.
export function mergeMotion(cur, from, to, clash = () => "to", { held = false } = {}) {
  const C = tree(cur), A = tree(from), B = tree(to);
  const merge = (c, a, b, path) => {
    if (same(a, b) || same(c, b)) return c;
    if (same(c, a)) return b;
    if (path.length < 6 && [c, a, b].every(isObj)) {
      const out = {};
      for (const k of new Set([...Object.keys(c), ...Object.keys(b), ...Object.keys(a)])) { const v = merge(own(c, k), own(a, k), own(b, k), [...path, k]); if (v !== undefined) out[k] = v; }
      return out;
    }
    return clash(path.join("/"), { cur: c, from: a, to: b }) === "cur" ? c : b;
  };
  const { orders: oc, ...c } = C, { orders: oa, ...a } = A, { orders: ob, ...b } = B;
  const t = merge(c, a, b, []);
  t.orders = {};
  for (const p of new Set([...Object.keys(oc), ...Object.keys(ob)])) t.orders[p] = order(oc[p] || [], oa[p] || [], ob[p] || []);
  if (held) {
    const back = (p, i) => { const l = (t.orders[p] ||= []), all = oc[p] || []; if (l.includes(i)) return; const prev = all.slice(0, all.indexOf(i)).reverse().find((x) => l.includes(x)); l.splice(prev == null ? 0 : l.indexOf(prev) + 1, 0, i); };
    const keepScene = (s) => { if (s != null && !LAYERS.includes(s) && !own(t.scene, s) && own(c.scene, s)) { t.scene[s] = c.scene[s]; back("scenes", s); } };
    for (const i of Object.keys(t.el)) if (own(c.el, i)) { t.place[i] ??= c.place[i]; keepScene(t.place[i]); back(t.place[i], i); }
    for (const k of ["caption", "sound"]) for (const x of Object.values(t[k])) keepScene(x.scene);
  }
  return untree(t);
}
// The order there is, with what the step moved, put in or took out.
function order(c, a, b) {
  if (same(a, b)) return c;
  if (same(c, a)) return b;
  const both = (l, o) => l.filter((x) => o.includes(x));
  const moved = !same(both(a, b), both(b, a));
  const base = moved ? b.filter((x) => c.includes(x) || !a.includes(x)) : c.filter((x) => b.includes(x) || !a.includes(x));
  const rest = moved ? c : b;
  const out = [...base];
  for (const x of rest) if (!out.includes(x) && (moved ? !a.includes(x) || b.includes(x) : !a.includes(x) || c.includes(x))) { const i = rest.indexOf(x), prev = rest.slice(0, i).reverse().find((y) => out.includes(y)); out.splice(prev == null ? 0 : out.indexOf(prev) + 1, 0, x); }
  return out;
}
// One step taken back on what is there now: where something was changed since, that stays.
export const undoMotion = (cur, before, after) => mergeMotion(cur, after, before, () => "cur", { held: true });

// What changed from a to b, by the thing it is in: [{kind, id, what: added | removed | changed, fields}]
export function changesIn(a, b) {
  const A = tree(a), B = tree(b), out = [];
  for (const kind of ["scene", "el", "caption", "sound"]) for (const i of new Set([...Object.keys(A[kind]), ...Object.keys(B[kind])])) {
    const x = own(A[kind], i), y = own(B[kind], i);
    if (same(x, y) && (kind !== "el" || A.place[i] === B.place[i])) continue;
    out.push({ kind, id: i, what: !x ? "added" : !y ? "removed" : "changed", thing: y || x, place: kind === "el" ? B.place[i] ?? A.place[i] : null, fields: x && y ? [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => !same(x[k], y[k])) : [] });
  }
  const doc = [...new Set([...Object.keys(A.doc), ...Object.keys(B.doc)])].filter((k) => !same(A.doc[k], B.doc[k]));
  if (doc.length) out.push({ kind: "doc", id: "doc", what: "changed", thing: b, place: null, fields: doc });
  for (const p of new Set([...Object.keys(A.orders), ...Object.keys(B.orders)])) { const x = A.orders[p] || [], y = B.orders[p] || [], both = (l, o) => l.filter((i) => o.includes(i)); if (!same(both(x, y), both(y, x))) out.push({ kind: "order", id: p, what: "changed", thing: null, place: p, fields: [] }); }
  return out;
}

// ---------- what looks wrong, without drawing it: widths are near enough, the page measures them

const sayT = (t) => `${Math.round(t * 100) / 100} s`;
const MOVES = ["x", "y", "w", "h", "scale", "scaleX", "scaleY", "rotate"];
const STILL = 4;          // more seconds than this with nothing moving in a scene reads as a slide
export function warnings(m, { colours = {}, has = () => true, fault = () => null } = {}) {
  const out = [], L = layoutOf(m), [W, H] = m.size, add = (at, say) => { if (out.length < 40) out.push({ ...at, say }); };
  const vars = { ...THEME_DEFAULT, ...colours, ...(m.theme || {}) }, known = (c) => [...String(c ?? "").matchAll(/var\(\s*--([\w-]+)/g)].map((x) => x[1]).filter((n) => !Object.hasOwn(vars, n));
  const size = (v) => `${Math.round(v)} px`;
  for (const [list, place] of lists(m)) {
    const p = L.scenes.find((x) => x.scene.id === place) || { scene: null, i: 0, start: 0, length: L.total, tail: L.total, into: 0 };
    if (p.scene && !list.length && !m.under?.length && !m.over?.length) add({ scene: place }, `nothing is in this scene (${sayT(p.start)} to ${sayT(p.start + p.length)})`);
    const c = { scene: p, W, H }, boxes = [], solids = [];
    // What moves when, in the scene's own seconds: its coming in, every arrival, leaving and key, and what plays all along.
    const moving = [[0, p.into]];
    const movesBy = (keys) => {
      for (const k in keys || {}) {
        const ks = keys[k];
        if (Array.isArray(ks) && ks.length > 1 && ks.some((x) => JSON.stringify(x[1]) !== JSON.stringify(ks[0][1]))) { const ts = ks.map((x) => timeOf(x[0], p)).filter(Number.isFinite); if (ts.length) moving.push([Math.min(...ts), Math.max(...ts)]); }
      }
    };
    movesBy(p.scene?.camera?.keys);
    if ([...(m.under || []), ...(m.over || [])].some((e) => !e.hidden && (e.type === "code" || e.type === "video" || e.loop || e.keys))) moving.push([0, Infinity]);
    // How far a text's box goes past the frame, as the camera has it. A camera on its way from one thing to another may
    // leave words behind: they are cut off only where they never stand in the frame whole. A slow zoom has to keep them.
    const past = (r, depth, t) => {
      const cam = p.scene && cameraAt(p.scene, t, c), d = depth ?? 1, z = cam ? 1 + (cam.zoom - 1) * d : 1, to = (v, mid, at) => mid + (v - (mid + (at - mid) * d)) * z;
      if (cam?.rotate) return null;
      const l = to(r.l, W / 2, cam?.x ?? W / 2), top = to(r.t, H / 2, cam?.y ?? H / 2), [side, by] = [["left", -l], ["top", -top], ["right", l + r.w * z - W], ["bottom", top + r.h * z - H]].sort((x, y) => y[1] - x[1])[0];
      return by > 0 ? { side, by, t } : null;
    };
    const cutOff = (r, depth, from, to) => {
      const first = past(r, depth, from), cam = p.scene?.camera;
      if (!cam) return first;
      const all = [first, ...[0.25, 0.5, 0.75, 1].map((f) => past(r, depth, from + (to - from) * f))], k = cam.keys || {};
      if (all.every(Boolean)) return first;
      const slow = !k.x && !k.y && !k.rotate && (k.zoom || []).every(([, v]) => v > 0.85 && v < 1.15);
      return slow && all.at(-1) ? { ...all.at(-1), late: true } : null;
    };
    for (const e of list) {
      const at = { scene: place, el: e.id }, sp = spanOf(e, c);
      for (const n of new Set([e.color, e.fill, e.stroke, e.svg].flatMap(known))) add(at, `there is no var(--${n}); the theme${Object.keys(colours).length ? " and the design system have" : " has"} ${Object.keys(vars).slice(0, 14).join(", ")}`);
      if (e.src && !has(e.src)) add(at, `${e.src} isn't there yet`);
      const bad = e.type === "code" && fault(e.code);
      if (bad) add(at, `its code can't run, so nothing of it shows: ${bad}`);
      if (e.hidden) continue;
      if (sp.from >= p.tail) { add(at, `never seen: it starts at ${sayT(sp.from)} and the scene is ${sayT(p.length)} long`); continue; }
      if (sp.to <= sp.from) { add(at, `never seen: it ends (${sayT(sp.to)}) before it starts (${sayT(sp.from)})`); continue; }
      for (const k in e.keys || {}) { const late = e.keys[k].filter((x) => timeOf(x[0], p) > p.tail + 1e-6); if (late.length) add(at, `its ${k} key at ${late[0][0]} is past the end of the scene (${sayT(p.length)})`); }
      const n = e.type === "text" && e.in && (e.in.by || e.in.type === "type") ? piecesOf(shownText(e), e.in.type === "type" ? "letter" : e.in.by) : 1, w = windows(e, sp, n);
      if (e.type === "code" || e.type === "video" || e.loop) moving.push([sp.from, sp.to]);
      if (e.in) moving.push([w.in.start, w.in.end]);
      if (e.out) moving.push([w.out.start, w.out.end]);
      movesBy(e.keys);
      const inWant = e.in && e.in.type !== "type" ? (e.in.length ?? 0.6) + (e.in.each ?? (e.in.by ? 0.06 : 0)) * (n - 1) : 0;
      if (e.in && inWant > (sp.leave - sp.from) * 0.8) add(at, `it takes ${sayT(inWant)} to arrive and is there for ${sayT(sp.leave - sp.from)}`);
      if (p.into > 0.2 && e.in && sp.from < p.into * 0.3) add(at, `it arrives while the scene itself is still coming in (the first ${sayT(p.into)}); from: ${Math.round(p.into * 60) / 100} or later reads better`);
      // A shape or a picture as it stands, for words that run into it. One that moves or turns is left alone, and so is a
      // path or a polygon: its box isn't where it is drawn.
      if (e.parent == null && (["image", "svg", "video"].includes(e.type) || (e.type === "shape" && ["rect", "ellipse", "line"].includes(e.shape || "rect"))) && !MOVES.some((k) => e.keys?.[k])) {
        const st = stateOf(e, Math.min(sp.leave - 0.02, Math.max(sp.from, w.in.end)), c);
        if (st && st.opacity > 0.05 && !st.rotate && st.scale > 0) {
          const [ax, ay] = anchorOf(e.anchor), sw = (st.w ?? 0) * st.scale, sh = Math.max(st.h ?? 0, st.strokeWidth ?? 0) * st.scale;
          if (sw > 0 && sh > 0) solids.push({ e, r: { l: st.x - ax * sw, t: st.y - ay * sh, w: sw, h: sh }, round: e.type === "shape" && e.shape === "ellipse", from: w.in.end, to: sp.leave });
        }
      }
      if (e.type !== "text" || e.parent != null) continue;
      const seen = sp.leave - Math.min(w.in.end, sp.leave), words = String(e.text).split("\n").flatMap(wordsOf).length;
      if (words > 3 && seen < words / 5) add(at, `${words} words are still for ${sayT(seen)}; people need about ${sayT(words / 3)}`);
      // As it rests: after it has arrived and after its last key before the end.
      const rest = Math.min(sp.leave - 0.02, Math.max(w.in.end, ...Object.values(e.keys || {}).flat().map((k) => timeOf(k[0], p)).filter((t) => t < sp.leave), sp.from));
      const s = stateOf(e, Math.max(sp.from, rest), c);
      if (!s) continue;
      const b = textBox(e, s);
      if (b.size * Math.abs(s.scale) < H * 0.018) add(at, `its letters are ${size(b.size * Math.abs(s.scale))} high on a frame of ${H}: too small to read in a video`);
      if (e.w && b.widest > e.w * 1.02) add(at, `a word is wider (about ${size(b.widest)}) than its w (${e.w})`);
      const r = { l: s.x - b.ax * b.w * s.scale, t: s.y - b.ay * b.h * s.scale, w: b.w * s.scale, h: b.h * s.scale };
      const cut = s.opacity > 0.05 ? cutOff(r, s.depth, rest, sp.leave - 0.02) : null;
      if (cut) add(at, `its text runs about ${size(cut.by)} past the ${cut.side} edge at ${sayT(p.start + cut.t)}${cut.late ? ", where the camera has gone by then" : e.w ? "" : "; give it a w to wrap in"}`);
      const ink = s.color && rgba(resolve(s.color, vars)), ground = rgba(resolve(p.scene?.background ?? m.background ?? "var(--ground)", vars));
      if (ink && ground && ink[3] > 0.5 && list.filter((x) => x.type !== "text").every((x) => list.indexOf(x) > list.indexOf(e)) && contrast(ink, ground) < 2.5) add(at, "its colour is hard to tell from the background");
      boxes.push({ e, r, from: w.in.end, to: sp.leave });
    }
    // Words that run into a shape or a picture: partly on it, partly off. Words on a panel or inside a ring are meant.
    const inside = (a, b, k = 2) => a.l >= b.l - k && a.t >= b.t - k && a.l + a.w <= b.l + b.w + k && a.t + a.h <= b.t + b.h + k;
    for (const a of boxes) for (const b of solids) {
      const t0 = Math.max(a.from, b.from), t1 = Math.min(a.to, b.to);
      const w = Math.min(a.r.l + a.r.w, b.r.l + b.r.w) - Math.max(a.r.l, b.r.l), h = Math.min(a.r.t + a.r.h, b.r.t + b.r.h) - Math.max(a.r.t, b.r.t);
      if (t1 - t0 <= 0.2 || w <= 4 || h <= 4 || inside(a.r, b.r) || inside(b.r, a.r)) continue;
      if (b.round) {
        const cx = b.r.l + b.r.w / 2, cy = b.r.t + b.r.h / 2, nx = Math.min(Math.max(cx, a.r.l), a.r.l + a.r.w), ny = Math.min(Math.max(cy, a.r.t), a.r.t + a.r.h);
        if (((nx - cx) / (b.r.w / 2)) ** 2 + ((ny - cy) / (b.r.h / 2)) ** 2 >= 1) continue;
      }
      add({ scene: place, el: a.e.id }, `its words run into the ${b.e.type === "shape" ? "shape" : b.e.type === "video" ? "video" : "picture"} ${b.e.id}, from ${sayT(p.start + t0)}`);
    }
    // A scene that stands still for long looks like a slide, and an agent sees single frames, not that.
    if (p.scene && list.length) {
      let at = 0, worst = null;
      const gap = (a, b) => { if (b - a > STILL && (!worst || b - a > worst[1] - worst[0])) worst = [a, b]; };
      for (const [a, b] of moving.sort((x, y) => x[0] - y[0])) { gap(at, Math.min(a, p.length)); at = Math.max(at, b); }
      gap(at, p.length);
      if (worst) add({ scene: place }, `nothing moves from ${sayT(p.start + worst[0])} to ${sayT(p.start + worst[1])} (${sayT(worst[1] - worst[0])}), so it looks like a slide: give it one slow thing, such as a camera that goes in, or make the scene shorter`);
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j], t0 = Math.max(a.from, b.from), t1 = Math.min(a.to, b.to);
      const w = Math.min(a.r.l + a.r.w, b.r.l + b.r.w) - Math.max(a.r.l, b.r.l), h = Math.min(a.r.t + a.r.h, b.r.t + b.r.h) - Math.max(a.r.t, b.r.t);
      if (t1 - t0 > 0.2 && w > 4 && h > 0.25 * Math.min(a.r.h, b.r.h) && !a.e.keys && !b.e.keys) add({ scene: place, el: b.e.id }, `it is on top of the text ${a.e.id}, from ${sayT(p.start + t0)}`);
    }
  }
  for (const x of [...m.captions, ...m.sounds]) {
    const at = placed(x, L, x.src ? "at" : "from");
    if (at != null && at >= L.total) add({ [x.src ? "sound" : "caption"]: x.id }, `it starts at ${sayT(at)}, after the end (${sayT(L.total)})`);
    if (x.src && !has(x.src)) add({ sound: x.id }, `${x.src} isn't there yet`);
    if (x.duck && !m.sounds.some((y) => y.id === x.duck.under)) add({ sound: x.id }, `duck: there is no sound ${x.duck.under}`);
  }
  return out;
}
const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// A text's box by the widths of common letters.
function textBox(e, s) {
  const size = s.size ?? DEFAULT_SIZE, bold = (e.weight ?? 600) >= 600, width = (t) => textWidth(t, size, bold) + lettersOf(t).length * (s.tracking ?? 0) * size;
  const lines = [];
  let widest = 0;
  for (const para of shownText(e, s.value).split("\n")) {
    let line = "";
    for (const { t: word, gap } of wordsOf(para)) { widest = Math.max(widest, width(word)); const next = line ? `${line}${gap && " "}${word}` : word; if (e.w && line && width(next) > e.w) { lines.push(line); line = word; } else line = next; }
    lines.push(line);
  }
  const [ax, ay] = anchorOf(e.anchor);
  return { size, widest, w: e.w && !e.keys?.w ? Math.max(...lines.map(width)) : Math.max(...lines.map(width)), h: lines.length * size * (e.lineHeight ?? 1.15), ax, ay, lines };
}
// A text's words as they read once its number has arrived: "48,000+", not "{value}+".
export const saysOf = (e) => shownText(e, e.keys?.value?.at(-1)?.[1] ?? e.value ?? 0);
// What an element is called where it has no name: its words, the id an agent gave it ("wheel", "speed-bar"), its kind.
// The page's own ids ("box", "circle-2") say no more than the kind.
const PLAIN_ID = /^(box|circle|line|item|image|picture|video|svg|group|code|text|rect|rectangle|ellipse|shape|path|polygon|el|element)(-\d+)?$/i;
export function nameOf(e) {
  const cut = (t) => { t = String(t).replace(/\s+/g, " ").trim(); return t.length > 32 ? `${t.slice(0, 31)}…` : t; };
  const id = String(e.id || ""), said = !PLAIN_ID.test(id) && /[a-z]{2}/i.test(id) ? id.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_.]+/g, " ").trim().toLowerCase() : "";
  if (e.type !== "text" && !e.name && said) return cut(said[0].toUpperCase() + said.slice(1));
  return e.name || (e.type === "text" ? cut(saysOf(e)) || "Text" : e.type === "shape" ? { rect: "Rectangle", ellipse: "Ellipse", line: "Line", polygon: "Polygon", path: "Path" }[e.shape || "rect"] : { image: "Picture", video: "Video", svg: "SVG", group: "Group", code: "Code" }[e.type]);
}

// ---------- captions from and to a file

const stamp = (t, mark) => { const ms = Math.round(t * 1000), p = (n, l = 2) => String(n).padStart(l, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)}${mark}${p(ms % 1000, 3)}`; };
export function readCaptions(text) {
  const out = [], at = (s) => { const p = s.replace(",", ".").split(":").map(Number); return p.reduce((a, b) => a * 60 + b, 0); };
  for (const block of String(text).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n\s*\n/)) {
    const lines = block.split("\n"), i = lines.findIndex((l) => l.includes("-->"));
    const m = i < 0 ? null : /((?:\d+:)?\d+:\d+[.,]\d+)\s*-->\s*((?:\d+:)?\d+:\d+[.,]\d+)/.exec(lines[i]);
    const words = m && lines.slice(i + 1).join("\n").replace(/<[^<>]*>|\{\\[^{}]*\}/g, "").trim();
    if (!words) continue;
    const from = r3(at(m[1])), to = r3(at(m[2]));
    if (to > from && to <= MAX_SECONDS) out.push({ from, to, text: words.slice(0, 600) });
  }
  return out;
}
export function captionsText(m, format = "srt") {
  const L = layoutOf(m), list = m.captions.map((c) => ({ a: placed(c, L), b: placed(c, L, "to"), text: c.text })).filter((c) => c.a != null).sort((x, y) => x.a - y.a), mark = format === "vtt" ? "." : ",";
  return (format === "vtt" ? "WEBVTT\n\n" : "") + list.map((c, i) => `${format === "vtt" ? "" : `${i + 1}\n`}${stamp(c.a, mark)} --> ${stamp(c.b, mark)}\n${c.text}\n`).join("\n");
}
